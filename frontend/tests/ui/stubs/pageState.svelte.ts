// Test stand-in for `$app/state`: a reactive `page` whose params and URL a test changes in place.
export const page = $state({ params: {} as Record<string, string>, url: new URL("http://localhost/") });
