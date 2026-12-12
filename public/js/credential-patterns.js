// Heuristic browser-only credential presets. No validity checks.
// Reference: https://docs.github.com/en/code-security/reference/secret-security/supported-secret-scanning-patterns
export const CREDENTIALS = [
  {
    "id": "aws_id",
    "label": "AWS access key ID",
    "group": "Cloud & infrastructure",
    "pattern": "\\b(?:AKIA|ASIA|ABIA|ACCA|A3T[A-Z0-9])[A-Z0-9]{16}\\b",
    "secret": true
  },
  {
    "id": "aws_secret",
    "label": "AWS secret access key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:aws_secret_access_key|awsSecretAccessKey)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9/+=]{40}(?![A-Za-z0-9/+=])",
    "secret": true
  },
  {
    "id": "aws_session",
    "label": "AWS STS session token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:aws_session_token|aws_security_token|awsSessionToken)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9/+=]{40,8192}(?![A-Za-z0-9/+=])",
    "secret": true
  },
  {
    "id": "google_api",
    "label": "Google Cloud / Gemini API key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])AIza[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "google_oauth",
    "label": "Google OAuth access token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])ya29\\.[A-Za-z0-9_-]{20,512}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "google_client",
    "label": "Google OAuth client secret",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])GOCSPX-[A-Za-z0-9_-]{28,64}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "gcp_service",
    "label": "Google service account private key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:private_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)-----BEGIN PRIVATE KEY-----\\\\n[A-Za-z0-9+/=\\\\n]{16,20000}?-----END PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "azure_storage",
    "label": "Azure storage account key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:AccountKey|azure_storage_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9+/]{86}==(?![A-Za-z0-9+/=])",
    "secret": true
  },
  {
    "id": "azure_sas",
    "label": "Azure SAS signature",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=[?&]sig=)[A-Za-z0-9%+/=]{20,256}(?![A-Za-z0-9%+/=])",
    "secret": true
  },
  {
    "id": "azure_client",
    "label": "Azure client secret",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:azure_client_secret|arm_client_secret)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "cloudflare_token",
    "label": "Cloudflare API token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:cloudflare_api_token|cf_api_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "cloudflare_tunnel",
    "label": "Cloudflare Tunnel token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:tunnel_token|cloudflare_tunnel_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "oracle_auth",
    "label": "Oracle Cloud auth token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:oci_auth_token|oracle_auth_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "kube_token",
    "label": "Kubernetes / kubeconfig token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:kube_token|kubernetes_token|service_account_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "heroku",
    "label": "Heroku API key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:heroku_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "vercel",
    "label": "Vercel access token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:vercel_token|vercel_access_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "firebase",
    "label": "Firebase legacy server key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:firebase_server_key|fcm_server_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "cloudflare_global",
    "label": "Cloudflare global API key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:cloudflare_api_key|cf_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[a-f0-9]{37}(?![a-f0-9])",
    "secret": true
  },
  {
    "id": "digitalocean",
    "label": "DigitalOcean PAT / OAuth",
    "group": "Cloud & infrastructure",
    "pattern": "\\b(?:dop|doo|dor)_v1_[a-f0-9]{64}\\b",
    "secret": true
  },
  {
    "id": "vault",
    "label": "HashiCorp Vault token",
    "group": "Cloud & infrastructure",
    "pattern": "\\b(?:hvs|hvb|hvr)\\.[A-Za-z0-9_-]{20,512}\\b",
    "secret": true
  },
  {
    "id": "terraform",
    "label": "Terraform Cloud API token",
    "group": "Cloud & infrastructure",
    "pattern": "\\b[A-Za-z0-9]{14}\\.atlasv1\\.[A-Za-z0-9_-]{40,128}\\b",
    "secret": true
  },
  {
    "id": "tailscale_auth",
    "label": "Tailscale auth key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])tskey-auth-[A-Za-z0-9_-]{16,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "tailscale_api",
    "label": "Tailscale API key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])tskey-api-[A-Za-z0-9_-]{16,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "supabase_secret",
    "label": "Supabase secret key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])sb_secret_[A-Za-z0-9_-]{20,256}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "supabase_pat",
    "label": "Supabase access token",
    "group": "Cloud & infrastructure",
    "pattern": "(?<![A-Za-z0-9_-])sbp_[a-f0-9]{40}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "supabase_role",
    "label": "Supabase service role key",
    "group": "Cloud & infrastructure",
    "pattern": "(?<=(?<![\\w-])(?:supabase_service_role_key|service_role_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+",
    "secret": true
  },
  {
    "id": "github_pat",
    "label": "GitHub classic PAT",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])ghp_[A-Za-z0-9]{36}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "github_oauth",
    "label": "GitHub OAuth token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])gho_[A-Za-z0-9]{36}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "github_user",
    "label": "GitHub App user token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])ghu_[A-Za-z0-9]{36}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "github_install",
    "label": "GitHub App installation token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])ghs_[A-Za-z0-9]{36}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "github_refresh",
    "label": "GitHub refresh token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])ghr_[A-Za-z0-9]{36}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "github_fine",
    "label": "GitHub fine-grained PAT",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])github_pat_[A-Za-z0-9_]{82}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "gitlab_pat",
    "label": "GitLab personal access token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])glpat-[A-Za-z0-9_-]{20,64}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "gitlab_runner",
    "label": "GitLab runner token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<![A-Za-z0-9_-])glrt-[A-Za-z0-9_-]{20,64}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "bitbucket",
    "label": "Bitbucket API token",
    "group": "Git, SSH & cryptography",
    "pattern": "(?<=(?<![\\w-])(?:bitbucket_api_token|bitbucket_token|bitbucket_app_password)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "ssh_open",
    "label": "OpenSSH private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN OPENSSH PRIVATE KEY-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END OPENSSH PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "ssh_rsa",
    "label": "RSA private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN RSA PRIVATE KEY-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END RSA PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "ssh_ec",
    "label": "EC private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN EC PRIVATE KEY-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END EC PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "ssh_dsa",
    "label": "DSA private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN DSA PRIVATE KEY-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END DSA PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "pkcs8",
    "label": "PKCS#8 private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN PRIVATE KEY-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "pkcs8_enc",
    "label": "Encrypted PKCS#8 private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN ENCRYPTED PRIVATE KEY-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END ENCRYPTED PRIVATE KEY-----",
    "secret": true
  },
  {
    "id": "pgp",
    "label": "PGP private key",
    "group": "Git, SSH & cryptography",
    "pattern": "-----BEGIN PGP PRIVATE KEY BLOCK-----[ \\t]*(?:\\r?\\n|\\\\n)[\\s\\S]{1,20000}?-----END PGP PRIVATE KEY BLOCK-----",
    "secret": true
  },
  {
    "id": "putty",
    "label": "PuTTY private key",
    "group": "Git, SSH & cryptography",
    "pattern": "PuTTY-User-Key-File-[23]:[^\\r\\n]{1,200}[\\s\\S]{1,20000}?Private-MAC:[ \\t]*[a-f0-9]{40,64}",
    "secret": true
  },
  {
    "id": "ssh_public",
    "label": "SSH public key (not secret)",
    "group": "Git, SSH & cryptography",
    "pattern": "\\b(?:ssh-(?:rsa|ed25519|dss)|ecdsa-sha2-nistp(?:256|384|521))[ \\t]+[A-Za-z0-9+/]{20,}={0,3}",
    "secret": false
  },
  {
    "id": "openai_project",
    "label": "OpenAI project key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-proj-[A-Za-z0-9_-]{30,256}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "openai_service",
    "label": "OpenAI service account key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-svcacct-[A-Za-z0-9_-]{30,256}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "openai_admin",
    "label": "OpenAI admin key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-admin-[A-Za-z0-9_-]{30,256}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "openai_legacy",
    "label": "OpenAI legacy key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-[A-Za-z0-9]{48}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "anthropic",
    "label": "Anthropic API key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-ant-api03-[A-Za-z0-9_-]{40,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "anthropic_admin",
    "label": "Anthropic admin key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-ant-admin01-[A-Za-z0-9_-]{40,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "huggingface",
    "label": "Hugging Face token",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])hf_[A-Za-z0-9]{30,64}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "groq",
    "label": "Groq API key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])gsk_[A-Za-z0-9]{40,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "openrouter",
    "label": "OpenRouter API key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])sk-or-v1-[a-f0-9]{64}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "perplexity",
    "label": "Perplexity API key",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])pplx-[A-Za-z0-9]{40,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "replicate",
    "label": "Replicate API token",
    "group": "AI & LLM",
    "pattern": "(?<![A-Za-z0-9_-])r8_[A-Za-z0-9]{30,64}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "mistral",
    "label": "Mistral API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:mistral_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "cohere",
    "label": "Cohere API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:cohere_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "deepseek",
    "label": "DeepSeek API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:deepseek_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "together",
    "label": "Together AI API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:together_api_key|togetherai_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "eleven",
    "label": "ElevenLabs API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:elevenlabs_api_key|xi-api-key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "pinecone",
    "label": "Pinecone API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:pinecone_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "wandb",
    "label": "Weights & Biases API key",
    "group": "AI & LLM",
    "pattern": "(?<=(?<![\\w-])(?:wandb_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "langsmith",
    "label": "LangSmith API key",
    "group": "AI & LLM",
    "pattern": "\\b(?:lsv2_(?:pt|sk)_|ls__)[A-Za-z0-9_-]{20,128}\\b",
    "secret": true
  },
  {
    "id": "slack_token",
    "label": "Slack bot / user / app token",
    "group": "SaaS & communication",
    "pattern": "\\bxox(?:b|p|a|r|s|c)-[A-Za-z0-9-]{15,200}\\b|\\bxapp-[A-Za-z0-9-]{20,256}\\b",
    "secret": true
  },
  {
    "id": "slack_webhook",
    "label": "Slack webhook",
    "group": "SaaS & communication",
    "pattern": "https:\\/\\/hooks\\.slack\\.com\\/services\\/[A-Za-z0-9]+\\/[A-Za-z0-9]+\\/[A-Za-z0-9]+",
    "secret": true
  },
  {
    "id": "discord_bot",
    "label": "Discord bot token",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:discord_token|discord_bot_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_-]{20,32}\\.[A-Za-z0-9_-]{5,8}\\.[A-Za-z0-9_-]{20,128}",
    "secret": true
  },
  {
    "id": "discord_webhook",
    "label": "Discord webhook",
    "group": "SaaS & communication",
    "pattern": "https:\\/\\/(?:discord(?:app)?\\.com)\\/api\\/(?:v\\d+\\/)?webhooks\\/\\d{15,22}\\/[A-Za-z0-9_-]{30,128}",
    "secret": true
  },
  {
    "id": "telegram",
    "label": "Telegram bot token",
    "group": "SaaS & communication",
    "pattern": "(?<!\\d)\\d{8,12}:[A-Za-z0-9_-]{35}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "twilio_key",
    "label": "Twilio API key SID",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:twilio_api_key|twilio_api_key_sid)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)SK[a-f0-9]{32}\\b",
    "secret": true
  },
  {
    "id": "twilio_auth",
    "label": "Twilio auth token / API secret",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:twilio_auth_token|twilio_api_secret)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[a-f0-9]{32}\\b",
    "secret": true
  },
  {
    "id": "sendgrid",
    "label": "SendGrid API key",
    "group": "SaaS & communication",
    "pattern": "\\bSG\\.[A-Za-z0-9_-]{22}\\.[A-Za-z0-9_-]{43}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "resend",
    "label": "Resend API key",
    "group": "SaaS & communication",
    "pattern": "(?<![A-Za-z0-9_-])re_[A-Za-z0-9_]{30,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "linear",
    "label": "Linear API key",
    "group": "SaaS & communication",
    "pattern": "(?<![A-Za-z0-9_-])lin_api_[A-Za-z0-9]{30,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "mailgun",
    "label": "Mailgun API key",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:mailgun_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "atlassian",
    "label": "Atlassian API token",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:atlassian_api_token|jira_api_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "paypal",
    "label": "PayPal client secret",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:paypal_client_secret)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "mailchimp",
    "label": "Mailchimp API key",
    "group": "SaaS & communication",
    "pattern": "\\b[a-f0-9]{32}-us\\d{1,3}\\b",
    "secret": true
  },
  {
    "id": "notion",
    "label": "Notion integration token",
    "group": "SaaS & communication",
    "pattern": "\\b(?:ntn_|secret_)[A-Za-z0-9]{30,128}\\b",
    "secret": true
  },
  {
    "id": "shopify",
    "label": "Shopify access token / secret",
    "group": "SaaS & communication",
    "pattern": "\\b(?:shpat|shpca|shppa|shpss)_[a-f0-9]{32}\\b",
    "secret": true
  },
  {
    "id": "stripe_live",
    "label": "Stripe live secret key",
    "group": "SaaS & communication",
    "pattern": "\\bsk_live_[A-Za-z0-9]{16,256}\\b",
    "secret": true
  },
  {
    "id": "stripe_test",
    "label": "Stripe test secret key",
    "group": "SaaS & communication",
    "pattern": "\\bsk_test_[A-Za-z0-9]{16,256}\\b",
    "secret": true
  },
  {
    "id": "stripe_restricted",
    "label": "Stripe restricted key",
    "group": "SaaS & communication",
    "pattern": "\\brk_(?:live|test)_[A-Za-z0-9]{16,256}\\b",
    "secret": true
  },
  {
    "id": "stripe_webhook",
    "label": "Stripe webhook signing secret",
    "group": "SaaS & communication",
    "pattern": "\\bwhsec_[A-Za-z0-9]{16,256}\\b",
    "secret": true
  },
  {
    "id": "datadog_api",
    "label": "Datadog API key",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:dd_api_key|datadog_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[a-f0-9]{32}\\b",
    "secret": true
  },
  {
    "id": "datadog_app",
    "label": "Datadog application key",
    "group": "SaaS & communication",
    "pattern": "(?<=(?<![\\w-])(?:dd_app_key|datadog_app_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[a-f0-9]{40}\\b",
    "secret": true
  },
  {
    "id": "sentry",
    "label": "Sentry auth token",
    "group": "SaaS & communication",
    "pattern": "\\b(?:sntrys_|sntryu_)[A-Za-z0-9_-]{30,512}\\b",
    "secret": true
  },
  {
    "id": "npm",
    "label": "npm access token",
    "group": "SaaS & communication",
    "pattern": "(?<![A-Za-z0-9_-])npm_[A-Za-z0-9]{36}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "pypi",
    "label": "PyPI upload token",
    "group": "SaaS & communication",
    "pattern": "(?<![A-Za-z0-9_-])pypi-[A-Za-z0-9_-]{40,1024}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "docker",
    "label": "Docker Hub PAT",
    "group": "SaaS & communication",
    "pattern": "(?<![A-Za-z0-9_-])dckr_pat_[A-Za-z0-9_-]{20,128}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "postgres",
    "label": "PostgreSQL credential URI",
    "group": "Database & connections",
    "pattern": "postgres(?:ql)?:\\/\\/[^:\\s/@]{0,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  },
  {
    "id": "mysql",
    "label": "MySQL credential URI",
    "group": "Database & connections",
    "pattern": "mysql:\\/\\/[^:\\s/@]{0,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  },
  {
    "id": "mongo",
    "label": "MongoDB credential URI",
    "group": "Database & connections",
    "pattern": "mongodb(?:\\+srv)?:\\/\\/[^:\\s/@]{0,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  },
  {
    "id": "redis",
    "label": "Redis credential URI",
    "group": "Database & connections",
    "pattern": "rediss?:\\/\\/[^:\\s/@]{0,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  },
  {
    "id": "rabbit",
    "label": "RabbitMQ credential URI",
    "group": "Database & connections",
    "pattern": "amqps?:\\/\\/[^:\\s/@]{0,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  },
  {
    "id": "mssql",
    "label": "SQL Server credential URI",
    "group": "Database & connections",
    "pattern": "(?:mssql|sqlserver):\\/\\/[^:\\s/@]{0,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  },
  {
    "id": "sqlserver",
    "label": "SQL Server connection password",
    "group": "Database & connections",
    "pattern": "(?<=(?<![\\w-])(?:Password|Pwd)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^;\\s\"']{4,256}",
    "secret": true
  },
  {
    "id": "jdbc",
    "label": "JDBC credential URI",
    "group": "Database & connections",
    "pattern": "jdbc:[A-Za-z0-9:]+:\\/\\/[^\\s\"'<>]{1,512}(?:[?;&]password=)[^\\s;&\"']{1,256}",
    "secret": true
  },
  {
    "id": "snowflake",
    "label": "Snowflake password",
    "group": "Database & connections",
    "pattern": "(?<=(?<![\\w-])(?:snowflake_password)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "elastic",
    "label": "Elasticsearch API key",
    "group": "Database & connections",
    "pattern": "(?<=(?<![\\w-])(?:elastic_api_key|elasticsearch_api_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[A-Za-z0-9_./+=~%-]{12,256}(?![A-Za-z0-9_./+=~%-])",
    "secret": true
  },
  {
    "id": "databricks",
    "label": "Databricks PAT",
    "group": "Database & connections",
    "pattern": "(?<![A-Za-z0-9_-])dapi[a-f0-9]{32}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "jwt",
    "label": "JSON Web Token (JWT)",
    "group": "Generic authentication",
    "pattern": "\\beyJ[A-Za-z0-9_-]{3,4096}\\.[A-Za-z0-9_-]{3,8192}\\.[A-Za-z0-9_-]{3,4096}(?![A-Za-z0-9_-])",
    "secret": true
  },
  {
    "id": "bearer",
    "label": "Authorization bearer token",
    "group": "Generic authentication",
    "pattern": "(?<=\\bBearer[ \\t]{1,8})[A-Za-z0-9._~+/-]{8,8192}={0,2}",
    "secret": true
  },
  {
    "id": "basic",
    "label": "Authorization basic credentials",
    "group": "Generic authentication",
    "pattern": "(?<=\\bBasic[ \\t]{1,8})[A-Za-z0-9+/]{8,4096}={0,2}",
    "secret": true
  },
  {
    "id": "generic_api",
    "label": "Generic API key",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:api[_-]?key|x-api-key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "client_secret",
    "label": "Generic client secret",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:client[_-]?secret)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "access_token",
    "label": "Generic access token",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:access[_-]?token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "refresh_token",
    "label": "Generic refresh token",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:refresh[_-]?token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "password",
    "label": "Generic password",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:password|passwd|db_password)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "cookie",
    "label": "Session cookie",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:session_id|sessionid|session_token)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "webhook_secret",
    "label": "Webhook signing secret",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:webhook_secret|signing_secret)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "encryption_key",
    "label": "Encryption key",
    "group": "Generic authentication",
    "pattern": "(?<=(?<![\\w-])(?:encryption_key|master_key)[\"']?[ \\t]{0,8}[:=][ \\t]{0,8}[\"']?)[^\\s\"'\\x60,;<>]{4,512}",
    "secret": true
  },
  {
    "id": "url_auth",
    "label": "Embedded URL credentials",
    "group": "Generic authentication",
    "pattern": "https?:\\/\\/[^:\\s/@]{1,128}:[^\\s/@]{1,512}@[^\\s\"'<>]{1,512}",
    "secret": true
  }
];
export const ALL_SECRETS = CREDENTIALS.filter(r => r.secret).map(r => `(?<${r.id}>${r.pattern})`).join('|');
export const SECRET_FLAGS = 'gi';
