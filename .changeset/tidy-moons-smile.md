---
"agents": patch
---

Mark the query cache TTL refresh as a React transition so `useAgent` no longer unmounts mounted UI to the nearest Suspense fallback on every `cacheTtl` expiry. React keeps the current UI up while the refreshed async query resolves.
