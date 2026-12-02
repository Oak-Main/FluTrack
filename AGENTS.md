# Agent instructions

## Code Review Rules

### Secrets and deploy safety
- Flag any committed secret, token, API key or .env content as P0.
- Flag changes to deploy or routing config (wrangler files, .github/workflows, redirects, DNS or route settings) that the PR description does not explain.

### Search traffic
- Flag removed or altered canonical tags, meta robots, sitemap, robots.txt, redirects or JSON-LD structured data, unless the PR says that is its purpose.
- Flag internal links or call-to-action links that no longer resolve.

### Scope
- In PRs described as visual, UI or polish work, flag any change to calculation logic, data pipelines or formulas.
- Leave formatting and lint issues to CI.
