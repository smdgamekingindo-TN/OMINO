// Existing admin and superadmin accounts keep their current access.
// Scoped roles are opt-in and their role is read from Postgres on each request.
const scopes = {
  catalog_manager: [
    "session", "overview", "catalog:read", "catalog:write", "shop:read", "shop:write", "areas:write",
  ],
  dispatcher: [
    "session", "overview", "orders:read", "orders:write", "riders:read",
  ],
  support_agent: [
    "session", "overview", "orders:read", "claims:read", "claims:write",
  ],
  finance_manager: [
    "session", "overview", "refunds:read", "refunds:write", "pricing:read", "pricing:write",
    "coupons:read", "coupons:write", "revenue:read",
  ],
  partner_manager: [
    "session", "overview", "partners:read", "partners:write", "riders:read", "riders:write",
  ],
} as const;

export type AdminPermission = (typeof scopes)[keyof typeof scopes][number] | "notifications:write";
export type AdminRole = "admin" | "superadmin" | keyof typeof scopes;

export function isAdminRole(role: string): role is AdminRole {
  return role === "admin" || role === "superadmin" || Object.hasOwn(scopes, role);
}

export function hasAdminPermission(role: string, permission: AdminPermission): boolean {
  if (!isAdminRole(role)) return false;
  if (role === "admin" || role === "superadmin") return true;
  return (scopes[role] as readonly string[]).includes(permission);
}
