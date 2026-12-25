<div align="center">
  <h1>GradeBook</h1>
  <p>Multi-tenant school administration PWA for grades, attendance, schedules, payments, and notifications.</p>

  [![Netlify Status](https://api.netlify.com/api/v1/badges/0e7aa32e-58a7-4bd1-83ce-8cf88e23c4b0/deploy-status)](https://app.netlify.com/projects/gradebookbeta/deploys)
  [![API Status](https://img.shields.io/website?url=https%3A%2F%2Fbackend.gradebook.pro%2Fapi%2Fhealth&up_message=online&down_message=nobueno&label=Backend)](https://backend.gradebook.pro/api/health)
  [![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](https://opensource.org/licenses/MIT)
</div>

## What it does

GradeBook runs multiple schools in a single MongoDB database scoped by `schoolId`, with separate views for SuperAdmins, Admins, Secretaries, Teachers, Students, and Parents.

- **Grades and reports.** Teachers record grades by class and subject, with student progress charts, period analysis, and printable grade reports.
- **Attendance and scheduling.** Track weekly class sessions and student attendance, view calendars and events, and generate timetables with the admin schedule wizard.
- **Payments and ratings.** Generate monthly tuition records, track paid, pending, and overdue status, and run teacher rating periods.
- **Notifications and PWA.** Send in-app and Web Push alerts via VAPID, switch between saved accounts on one device, and install on iOS, Android, or desktop in English and Greek.
- **Platform controls.** SuperAdmins manage school owners, per-school feature toggles, maintenance mode, system logs, and PM2 status.

## Local setup

Requires Node.js `>= 20.6.0` and a MongoDB connection string.

1. Install dependencies:
   ```bash
   npm install
   npm install --prefix frontend
   ```
2. Copy `backend/.env.example` to `backend/.env` and fill in `MONGO_URI`, `JWT_SECRET`, and `FRONTEND_URL`. Add `VAPID_*` keys for Web Push and `SMTP_*` keys for credential emails if needed.
3. Start the backend and Vite dev server:
   ```bash
   npm run dev
   ```
   The frontend runs on `http://localhost:3000` and talks to the backend on `http://127.0.0.1:5000`.

## First-time superadmin setup

GradeBook does not expose a public HTTP route for creating the initial superadmin. On a fresh database, run the CLI script from the server shell with `MONGO_URI` configured in `backend/.env`:

```bash
read -s SUPERADMIN_PASSWORD && SUPERADMIN_NAME="Admin" SUPERADMIN_EMAIL="admin@gradebook.pro" SUPERADMIN_PASSWORD="$SUPERADMIN_PASSWORD" node --env-file=backend/.env backend/scripts/createSuperAdmin.js
```

The script refuses to run if a superadmin already exists. Using `read -s` keeps the password out of shell history and process arguments.

## Commands

- `npm run dev` starts Express with nodemon and Vite together.
- `npm run server` starts only the backend on port `5000`.
- `npm run client` starts only the frontend on port `3000`.
- `npm test` runs the Jest suite against `mongodb-memory-server`.
- `npm run build` installs frontend packages and builds `frontend/build`.
- `pm2 start ecosystem.config.js --env production` runs the backend in PM2 cluster mode.

## Stack

- **Frontend.** React 18, Vite, Redux Toolkit, React Router, Tailwind CSS, shadcn/ui, Radix UI, i18next, and Workbox precaching via `vite-plugin-pwa`.
- **Backend.** Node.js, Express, MongoDB with Mongoose, JWT with MongoDB-backed refresh sessions, bcryptjs, Helmet, `express-rate-limit`, Pino, Nodemailer, and `web-push`.
- **Testing.** Jest, Supertest, and `mongodb-memory-server`.

## License

MIT. See [LICENSE](LICENSE).
