# DreemyCards Security Fixes - Phase 2 (HIGH)

## Implemented
- [x] Prisma update to 6.12.0
- [x] Redis-ready distributed rate limiting with in-memory fallback
- [x] IDOR guards for selling and team editing flows
- [x] Security regression tests for audit and rate limiting

## Deployment Checklist
- [ ] Redis instance configured (`REDIS_URL`)
- [ ] Rate-limit values tuned by command
- [ ] IDOR checks validated in Discord interactions
- [ ] Code review completed
- [ ] Tested with real Discord interactions

## Performance Notes
- Redis connection pooling is recommended in production.
- Rate-limit keys auto-expire after the configured window.
- The in-memory fallback keeps the app safe in local or single-instance environments.
