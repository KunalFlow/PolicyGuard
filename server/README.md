# PolicyGuard server

## Security warning: there is no authentication yet

The `X-Organization-Id` header is a temporary, development-only way to choose a
tenant. **It is not authentication and not a security control.** Anyone who can
reach the API can read or change any organization's data by sending its ID.

Do not expose this server publicly or store real customer data in it until
login replaces the header (M6). Tenant routes are refused when
`NODE_ENV=production`.
