import express from "express";
import path from "path";
import cors from "cors";
import expressLayouts from "express-ejs-layouts";
import mainRoutes from "./src/routes/index.js";
import { pageLimiter } from "./src/middleware/rateLimiters.js";
import { i18nMiddleware } from "./src/middleware/i18n.js";
import dotenv from "dotenv";
dotenv.config();

const app = express();
const __dirname = path.resolve();

// View Engine Setup
app.use(expressLayouts);
app.set("layout", "./layouts/main");
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "src/views"));

app.set("trust proxy", 1);

const corsOptions = process.env.CORS_OPTIONS?.split(",");
const SITE_URL = process.env.SITE_URL || "https://utils.leviro.net";

// Middleware
app.use(
  express.static(path.join(__dirname, "public"), {
    setHeaders: (res, filePath) => {
      if (filePath.endsWith("sw.js") || filePath.endsWith("manifest.json")) {
        // Service worker / manifest must always revalidate so updates land
        res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      } else if (/\.(?:png|jpg|jpeg|svg|webp|ico|woff2?)$/i.test(filePath)) {
        res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
      } else if (/\.(?:css|js)$/i.test(filePath)) {
        // CSS/JS aren't fingerprinted yet, so revalidate on each load
        res.setHeader("Cache-Control", "public, max-age=0, must-revalidate");
      }
    },
  }),
);

// SEO defaults: expose siteUrl + canonicalUrl to every view
app.use((req, res, next) => {
  res.locals.siteUrl = SITE_URL;
  res.locals.canonicalUrl = `${SITE_URL}${req.path === "/" ? "/" : req.path.replace(/\/$/, "")}`;
  next();
});

// i18n: detect locale from URL prefix, expose t(), locale, dir, alternate URLs
app.use(i18nMiddleware);

// HTML responses should never be stale-cached by browsers
app.use((req, res, next) => {
  res.setHeader("Cache-Control", "no-cache");
  next();
});
app.use(
  cors({
    origin: corsOptions,
    methods: ["GET", "POST"],
  }),
);
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true, limit: "1mb" }));

// Apply page navigation limit only to GET HTML requests so per-API
// limits in the router can apply tighter rules independently.
app.use((req, res, next) => {
  if (req.method === "GET" && !req.path.startsWith("/api/")) {
    return pageLimiter(req, res, next);
  }
  next();
});

// Routes — same router mounted at /ar (Arabic) and / (English)
app.use("/ar", mainRoutes);
app.use("/", mainRoutes);

// Unknown-locale redirect: /fr/... → /...  (any 2-letter prefix that isn't "ar")
app.use((req, res, next) => {
  const match = req.path.match(/^\/([a-z]{2})(\/.*)?$/i);
  if (match && match[1].toLowerCase() !== "ar") {
    return res.redirect(301, match[2] || "/");
  }
  next();
});

// 404 handler
app.use((req, res) => {
  const locale = res.locals.locale ?? "en";
  res.status(404).render("404", {
    title: locale === "ar" ? "404 — الصفحة غير موجودة" : "404 — Page Not Found",
    description:
      locale === "ar"
        ? "الصفحة التي تبحث عنها غير موجودة."
        : "The page you are looking for does not exist.",
  });
});

// Error Handler
app.use((err, req, res, next) => {
  console.log(err);
  return res.status(500).render("error", {
    title: "Error",
    description: "Something went wrong",
    message: "Internal Server Error",
  });
});

import { createServer } from "http";
import { Server } from "socket.io";

const server = createServer(app);
const io = new Server(server);

// Make io available in routes
app.use((req, res, next) => {
  req.io = io;
  next();
});

const PORT = process.env.PORT || 3000;
// Bind to loopback by default: nginx proxies to 127.0.0.1. Set HOST=0.0.0.0 to expose it.
const HOST = process.env.HOST || "127.0.0.1";
server.listen(PORT, HOST, () =>
  console.log(`Server running on http://localhost:${PORT}`),
);
