# Admin roles
Existing `admin` and `superadmin` accounts keep full access. A scoped role must
be assigned explicitly by a trusted operator. The API reads the database role
on every authenticated request; role changes don't rely on the client or on
reissuing the token. Unknown roles fail closed.

| Database role | Scope |
| --- | --- |
| `catalog_manager` | Products, categories, banners, storefront and service areas |
| `dispatcher` | Read and update orders, assign riders, read the rider roster |
| `support_agent` | Read orders and review/resolve claims, not payment refunds |
| `finance_manager` | Read/write pricing and coupons, read/reconcile/issue refunds, read revenue |
| `partner_manager` | Review partner applications and manage rider and merchant records/credentials |

The existing trusted `admin:create` operator script accepts an explicit
`ADMIN_ROLE` environment variable. Updating an existing account without this
variable leaves the role untouched. For a scoped account set it explicitly.
Use an isolated environment to provision and test accounts first; this change
does not assign new roles to existing users.

The admin API returns 403 for out-of-scope operations. The overview keeps its
existing response shape but omits unauthorized records. Existing admin clients
may still display out-of-scope controls; the API is the enforcement point.
