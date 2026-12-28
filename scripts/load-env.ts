try {
  process.loadEnvFile(".env.local");
} catch (error) {
  const code =
    typeof error === "object" && error !== null && "code" in error ? error.code : undefined;
  if (code !== "ENOENT") throw error;
}
