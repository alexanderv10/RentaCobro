export const tenantIdPattern = /^[0-9]{10}$/;

export async function tenantLoginEmail(tenantId) {
  const bytes = new TextEncoder().encode(`rentacobro:tenant:${tenantId}`);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  return `tenant-${hex.slice(0, 48)}@rentacobro.example.com`;
}
