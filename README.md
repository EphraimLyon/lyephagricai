# Lyeph Vehicle Sharing Platform

A peer-to-peer vehicle-sharing platform connecting vehicle owners with people seeking temporary vehicle access.

## Initial Market
Abuja, Nigeria.

## Architecture
Polyglot microservices architecture.

## Technology Stack

- Frontend: Next.js, React Native and Expo
- API Gateway: Kong
- Authentication: Keycloak
- Backend: NestJS, Go and Python
- Databases: PostgreSQL
- Caching: Redis
- Messaging: RabbitMQ
- Containerisation: Podman
- Version Control: Git

## Project Structure

- `apps/` – Frontend applications
- `services/` – Backend microservices
- `infrastructure/` – Infrastructure configurations
- `documentation/` – Technical documentation
- `scripts/` – Automation scripts
- `tests/` – Testing

## Development Status

Initial development and infrastructure setup.

# LyephAgricAI

Monorepo: Next.js (web) + NestJS (api) + PostgreSQL/Prisma (database) + Redis.

## Requirements
Node.js 20+, pnpm, Docker Desktop, Git.

## First-time setup (run from this folder)

```bash
pnpm install
docker compose up -d          # PostgreSQL + Redis
pnpm db:migrate               # when asked for a migration name, type: init
pnpm db:build                 # generates Prisma client + builds @lyeph/database
pnpm db:seed                  # creates the roles
```

## Run (two terminals)

```bash
pnpm dev:api    # http://localhost:4000/docs  (Swagger)
pnpm dev:web    # http://localhost:3000
```

Register at http://localhost:3000/register with the Farmer role, then add a farm.

## Environment files
The `.env` files included are for local development only. They are git-ignored.
Change JWT_SECRET before deploying anywhere. Never commit real secrets.
