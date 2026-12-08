//! `git-context:*`：分支徽标所需的 HEAD 读取与会话目录解析（对应原 main/git-context，直读 .git/HEAD，不起子进程）。
//! PR 关联（pr-refs）在 Tauri 版没有写入方，列表恒为空。
use rusqlite::Connection;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const SCAN_LIMIT: i64 = 200;
const MAX_LINKED_SCAN: usize = 2000;
const EDIT_TOOLS: [&str; 6] = ["Edit", "Write", "MultiEdit", "NotebookEdit", "edit", "write"];

pub fn owns(channel: &str) -> bool {
    channel.starts_with("git-context:")
}

fn head_location(workdir: &Path) -> Option<PathBuf> {
    let mut dir = workdir.to_path_buf();
    for _ in 0..50 {
        let dot = dir.join(".git");
        if let Ok(md) = std::fs::metadata(&dot) {
            if md.is_dir() {
                return Some(dot.join("HEAD"));
            }
            let text = std::fs::read_to_string(&dot).ok()?;
            let rest = text.lines().find_map(|l| l.strip_prefix("gitdir:"))?.trim();
            return Some(dir.join(rest).join("HEAD"));
        }
        dir = dir.parent()?.to_path_buf();
    }
    None
}

pub(crate) fn parse_head(content: &str) -> Option<Value> {
    let line = content.lines().next().unwrap_or("").trim();
    if let Some(b) = line.strip_prefix("ref:").map(str::trim).and_then(|r| r.strip_prefix("refs/heads/")) {
        return Some(json!({ "kind": "branch", "branch": b, "shortSha": null }));
    }
    if line.len() == 40 && line.chars().all(|c| c.is_ascii_hexdigit()) {
        return Some(json!({ "kind": "detached", "branch": null, "shortSha": &line[..8] }));
    }
    None
}

fn read_head(workdir: &Path) -> Option<Value> {
    parse_head(&std::fs::read_to_string(head_location(workdir)?).ok()?)
}

/// 工具调用 content(JSON 文本) → 候选工作目录：exec 的 cwd、Bash 开头的字面量 `cd <abs> &&`、编辑类的文件所在目录。
pub(crate) fn dir_candidate(content: &str) -> Option<String> {
    let v: Value = serde_json::from_str(content).ok()?;
    let input = v.get("input")?.as_object()?;
    let tool = v.get("toolName")?.as_str()?;
    let abs = |s: &str| Path::new(s).is_absolute();
    if tool == "exec" {
        if let Some(c) = input.get("cwd").and_then(Value::as_str).filter(|c| !c.trim().is_empty() && abs(c)) {
            return Some(c.to_string());
        }
    }
    if tool == "Bash" {
        if let Some(cmd) = input.get("command").and_then(Value::as_str) {
            if let Some(d) = leading_cd(cmd) {
                return Some(d);
            }
        }
    }
    if EDIT_TOOLS.contains(&tool) {
        if let Some(fp) = input.get("file_path").or_else(|| input.get("path")).and_then(Value::as_str).filter(|p| abs(p)) {
            return Path::new(fp).parent().map(|p| p.to_string_lossy().into_owned());
        }
    }
    None
}

fn leading_cd(cmd: &str) -> Option<String> {
    let rest = cmd.trim_start().strip_prefix("cd")?;
    if !rest.starts_with(char::is_whitespace) {
        return None;
    }
    let rest = rest.trim_start();
    let rest = rest.strip_prefix("-- ").map(str::trim_start).unwrap_or(rest);
    let (dir, after) = match rest.chars().next()? {
        q @ ('\'' | '"') => {
            let end = rest[1..].find(q)?;
            (&rest[1..1 + end], &rest[end + 2..])
        }
        _ => {
            let end = rest.find(|c: char| c.is_whitespace() || matches!(c, ';' | '&' | '|')).unwrap_or(rest.len());
            (&rest[..end], &rest[end..])
        }
    };
    let after = after.trim_start().strip_prefix("&&")?;
    let later_switch = after.split(|c: char| c.is_whitespace() || matches!(c, ';' | '&' | '|' | '(' | ')' | '\'' | '"')).any(|w| matches!(w, "cd" | "pushd" | "popd"));
    let bad = dir.chars().any(|c| (c as u32) < 0x20 || "$`\\*?{}".contains(c));
    (!dir.is_empty() && !bad && !later_switch && Path::new(dir).is_absolute()).then(|| dir.to_string())
}

fn tool_use_contents(conn: &Connection, sid: &str, limit: usize) -> Vec<String> {
    let mut out = Vec::new();
    let Ok(mut st) = conn.prepare(
        "SELECT content FROM messages WHERE session_id = ?1 AND role = 'tool_use' AND rewind_at IS NULL \
         AND created_at > COALESCE((SELECT cleared_at FROM sessions WHERE id = ?1), -1) \
         ORDER BY created_at DESC, rowid DESC LIMIT ?2 OFFSET ?3",
    ) else { return out };
    while out.len() < limit {
        let Ok(rows) = st.query_map(rusqlite::params![sid, SCAN_LIMIT, out.len() as i64], |r| r.get::<_, String>(0)) else { break };
        let page: Vec<String> = rows.flatten().collect();
        let n = page.len();
        out.extend(page);
        if (n as i64) < SCAN_LIMIT {
            break;
        }
    }
    out
}

fn str_arg(v: &Value, k: &str) -> Option<String> {
    v.get(k).and_then(Value::as_str).filter(|s| !s.is_empty()).map(str::to_string)
}

fn get_for_session(conn: &Connection, input: &Value) -> Value {
    let empty = json!({ "workdir": null, "head": null, "source": null });
    let Some(sid) = str_arg(input, "sessionId") else { return empty };
    if str_arg(input, "remoteHostId").is_some() {
        return empty; // SSH 远端不在 Tauri 版范围
    }
    let hit = |dir: &str, source: &str| read_head(Path::new(dir)).map(|h| json!({ "workdir": dir, "head": h, "source": source }));
    if let Some(dir) = tool_use_contents(conn, &sid, SCAN_LIMIT as usize).iter().find_map(|c| dir_candidate(c)) {
        if let Some(r) = hit(&dir, "telemetry") {
            return r;
        }
    }
    if let Some(r) = str_arg(input, "worktreePath").and_then(|d| hit(&d, "worktree")) {
        return r;
    }
    str_arg(input, "workingDir").and_then(|d| hit(&d, "workingDir")).unwrap_or(empty)
}

/// 目录所在的 linked worktree 根：向上找到 `.git` 是文件（而不是目录）的那一层。
fn linked_worktree_root(dir: &Path) -> Option<PathBuf> {
    let mut d = dir.to_path_buf();
    for _ in 0..50 {
        if let Ok(md) = std::fs::metadata(d.join(".git")) {
            return md.is_file().then_some(d);
        }
        d = d.parent()?.to_path_buf();
    }
    None
}

fn find_linked_worktree(conn: &Connection, sid: &str) -> Value {
    let mut seen = std::collections::HashSet::new();
    for c in tool_use_contents(conn, sid, MAX_LINKED_SCAN) {
        let Some(dir) = dir_candidate(&c) else { continue };
        if !seen.insert(dir.clone()) {
            continue;
        }
        if let Some(root) = linked_worktree_root(Path::new(&dir)) {
            let branch = read_head(&root).and_then(|h| h.get("branch").cloned()).unwrap_or(Value::Null);
            return json!({ "workdir": root.to_string_lossy(), "branch": branch });
        }
    }
    Value::Null
}

pub fn invoke(conn: &Connection, channel: &str, args: &[Value]) -> Result<Value, String> {
    let a = |i: usize| args.get(i).cloned().unwrap_or(Value::Null);
    match channel {
        "git-context:get" => {
            let w = a(0).as_str().filter(|s| !s.is_empty()).ok_or("[INVALID_PARAMS] workdir required")?.to_string();
            Ok(json!({ "workdir": w, "head": read_head(Path::new(&w)) }))
        }
        "git-context:get-for-session" => Ok(get_for_session(conn, &a(0))),
        "git-context:find-linked-worktree" => Ok(str_arg(&a(0), "sessionId").map(|s| find_linked_worktree(conn, &s)).unwrap_or(Value::Null)),
        // HEAD 变化推送未实现；徽标在会话切换时重新读取。
        "git-context:watch" | "git-context:unwatch" => Ok(Value::Null),
        "git-context:pr-refs:list" | "git-context:pr-refs:list-all" => Ok(json!([])),
        other => Err(format!("[NOT_IMPLEMENTED] {other} is not available in the Tauri build yet")),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn head_parsing() {
        assert_eq!(parse_head("ref: refs/heads/feat/x\n").unwrap()["branch"], "feat/x");
        assert_eq!(parse_head(&format!("{}\n", "a".repeat(40))).unwrap()["shortSha"], "aaaaaaaa");
        assert!(parse_head("ref: refs/tags/v1").is_none());
    }

    #[test]
    fn candidates() {
        let c = |t: &str, i: Value| dir_candidate(&json!({ "toolName": t, "input": i }).to_string());
        assert_eq!(c("exec", json!({ "cwd": "/a/b" })).as_deref(), Some("/a/b"));
        assert_eq!(c("Edit", json!({ "file_path": "/a/b/c.rs" })).as_deref(), Some("/a/b"));
        assert_eq!(c("Bash", json!({ "command": "cd /x/y && ls" })).as_deref(), Some("/x/y"));
        assert_eq!(c("Bash", json!({ "command": "cd '/x y' && ls" })).as_deref(), Some("/x y"));
        assert_eq!(c("Bash", json!({ "command": "cd /x && cd /z && ls" })), None);
        assert_eq!(c("Bash", json!({ "command": "cd rel && ls" })), None);
        assert_eq!(c("Bash", json!({ "command": "cd $HOME && ls" })), None);
        assert_eq!(c("Read", json!({ "file_path": "/a/b" })), None);
    }

    #[test]
    fn reads_real_repo_head() {
        let d = std::env::temp_dir().join(format!("gc-{}", std::process::id()));
        std::fs::create_dir_all(d.join(".git")).unwrap();
        std::fs::write(d.join(".git/HEAD"), "ref: refs/heads/main\n").unwrap();
        std::fs::create_dir_all(d.join("sub/deep")).unwrap();
        assert_eq!(read_head(&d.join("sub/deep")).unwrap()["branch"], "main");
        std::fs::remove_dir_all(&d).ok();
    }
}
