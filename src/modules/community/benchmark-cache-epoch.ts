let benchmarkDataCacheVersion = 0;

export function getBenchmarkDataCacheVersion(): number {
  return benchmarkDataCacheVersion;
}

export function invalidateBenchmarkDataCache(): void {
  benchmarkDataCacheVersion += 1;
}
