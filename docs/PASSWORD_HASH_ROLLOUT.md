# Roll out Argon2id safely

The API accepts existing salted scrypt hashes and Argon2id. New passwords,
resets and partner applications use Argon2id only when explicitly enabled. The
default remains scrypt until all origins can read both formats. No password, session
token, or live row is rewritten by release. An old scrypt record remains usable
until its password changes. Do not run a bulk migration: existing hashes cannot
be rehashed as passwords.

For a mixed-replica deployment, first run the compatibility release with
`OMINO_PASSWORD_HASH_WRITE=scrypt` on every API origin. Confirm every staging
replica can verify an Argon2id credential, and measure memory/CPU with authorized
test traffic. Then set `OMINO_PASSWORD_HASH_WRITE=argon2id` explicitly. After the
first Argon2id write, roll back only to code that reads both formats. Switching
writers back to scrypt does not convert existing Argon2id records. Auth rate
limiting remains active.
