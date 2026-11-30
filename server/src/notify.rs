//! 验证码推送：通过 Telegram Bot API 把验证码发到指定聊天（ureq + rustls，同步调用放进阻塞线程池）。
use std::time::Duration;

#[derive(Clone)]
pub struct Telegram {
    token: String,
    chat_id: String,
}

impl Telegram {
    /// 读取 CINDY_SERVER_TELEGRAM_TOKEN 与 CINDY_SERVER_TELEGRAM_CHAT_ID；缺一则不启用。
    pub fn from_env() -> Option<Self> {
        let token = std::env::var("CINDY_SERVER_TELEGRAM_TOKEN").ok()?.trim().to_string();
        let chat_id = std::env::var("CINDY_SERVER_TELEGRAM_CHAT_ID").ok()?.trim().to_string();
        Self::new(token, chat_id)
    }

    /// 令牌会拼进请求路径，只接受预期字符；chat id 只接受（可带负号的）数字。
    pub fn new(token: String, chat_id: String) -> Option<Self> {
        let token_ok = !token.is_empty() && token.chars().all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '_' | '-'));
        let digits = chat_id.strip_prefix('-').unwrap_or(&chat_id);
        let chat_ok = !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit());
        (token_ok && chat_ok).then_some(Self { token, chat_id })
    }

    pub async fn send_code(&self, email: &str, code: &str) -> Result<(), String> {
        let this = self.clone();
        let text = format!("Cindy 登录验证码 {code}（10 分钟内有效），账号 {email}");
        tokio::task::spawn_blocking(move || this.send_blocking(&text))
            .await
            .map_err(|e| format!("发送线程异常: {e}"))?
    }

    fn send_blocking(&self, text: &str) -> Result<(), String> {
        let agent: ureq::Agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(10)))
            .http_status_as_error(false)
            .build()
            .into();
        let url = format!("https://api.telegram.org/bot{}/sendMessage", self.token);
        // 错误信息里不带 URL（含令牌），只给状态码或错误类别。
        let res = agent
            .post(&url)
            .send_form([("chat_id", self.chat_id.as_str()), ("text", text)])
            .map_err(|e| format!("请求失败: {}", error_kind(&e)))?;
        let status = res.status().as_u16();
        if (200..300).contains(&status) {
            Ok(())
        } else {
            Err(format!("Telegram 返回 HTTP {status}"))
        }
    }
}

fn error_kind(e: &ureq::Error) -> &'static str {
    match e {
        ureq::Error::Timeout(_) => "超时",
        ureq::Error::HostNotFound => "域名解析失败",
        ureq::Error::ConnectionFailed => "连接失败",
        ureq::Error::Io(_) => "网络 IO 错误",
        ureq::Error::Tls(_) | ureq::Error::Rustls(_) => "TLS 错误",
        _ => "其他错误",
    }
}

#[cfg(test)]
mod tests {
    use super::Telegram;

    #[test]
    fn accepts_normal_token_and_chat_id() {
        assert!(Telegram::new("123456:ABC-def_ghi".into(), "987654321".into()).is_some());
        assert!(Telegram::new("123456:ABC".into(), "-1001234567890".into()).is_some());
    }

    #[test]
    fn rejects_values_that_could_alter_the_request() {
        assert!(Telegram::new("abc/../x".into(), "1".into()).is_none());
        assert!(Telegram::new("123:ABC?x=1".into(), "1".into()).is_none());
        assert!(Telegram::new("123:ABC".into(), "1&text=x".into()).is_none());
        assert!(Telegram::new("".into(), "1".into()).is_none());
        assert!(Telegram::new("123:ABC".into(), "".into()).is_none());
        assert!(Telegram::new("123:ABC".into(), "-".into()).is_none());
    }
}
