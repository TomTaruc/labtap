const SENSITIVE_PATTERNS: Array<[RegExp, string]> = [
  [
    /\b(password|passwd|pwd|passcode|secret|api[_-]?key|token|bearer)\s*[:=]\s*(['"]?)([^\s'",;}{]+)\2/gi,
    "$1: [REDACTED]",
  ],
  [/(Pa\$\$w0rd[^\s]*|P@ssw0rd[^\s]*|Admin123[^\s]*|Passw0rd[^\s]*)/gi, "[REDACTED_CREDENTIAL]"],
  [/\bAIza[0-9A-Za-z\-_]{20,}\b/g, "[REDACTED_API_KEY]"],
  [/\blp_[0-9A-Za-z\-_]{20,}\b/g, "[REDACTED_LOCAL_TOKEN]"],
];

export function redactSensitiveText(input: string, knownSecrets: string[] = []): string {
  if (!input) return input;
  let out = input;
  for (const [pattern, replacement] of SENSITIVE_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  for (const secret of knownSecrets) {
    if (secret && secret.length >= 3) {
      out = out.split(secret).join("[REDACTED]");
    }
  }
  return out;
}

export function redactObject<T>(value: T, knownSecrets: string[] = []): T {
  if (typeof value === "string") {
    return redactSensitiveText(value, knownSecrets) as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => redactObject(item, knownSecrets)) as unknown as T;
  }
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      const lower = k.toLowerCase();
      if (
        lower.includes("password") ||
        lower.includes("passwd") ||
        lower.includes("secret") ||
        lower.includes("apikey") ||
        lower.includes("api_key") ||
        lower.includes("token")
      ) {
        out[k] = "[REDACTED]";
      } else {
        out[k] = redactObject(v, knownSecrets);
      }
    }
    return out as T;
  }
  return value;
}
