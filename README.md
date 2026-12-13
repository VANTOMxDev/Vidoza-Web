<div align="center">

<img src="https://vidoza-web.pages.dev/icon.png" alt="Vidoza logo" width="112" height="112" />

# Vidoza Web

### Discover · Analyze · Select · Download

**A clean, Arabic-first web experience for discovering and downloading publicly available media.**

منصة ويب عربية لاكتشاف روابط الوسائط العامة وتحليلها واختيار الملفات والجودات المتاحة لتنزيلها بسهولة.

<br />

[![React](https://img.shields.io/badge/React-18-149ECA?style=for-the-badge&logo=react&logoColor=white)](https://react.dev/)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?style=for-the-badge&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Vite](https://img.shields.io/badge/Vite-5-646CFF?style=for-the-badge&logo=vite&logoColor=white)](https://vite.dev/)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-3-06B6D4?style=for-the-badge&logo=tailwindcss&logoColor=white)](https://tailwindcss.com/)
[![Cloudflare Pages](https://img.shields.io/badge/Cloudflare-Pages-F38020?style=for-the-badge&logo=cloudflare&logoColor=white)](https://pages.cloudflare.com/)

[![GitHub stars](https://img.shields.io/github/stars/vantom-404/Vidoza-Web?style=for-the-badge&logo=github&color=7C3AED&label=STARS)](https://github.com/vantom-404/Vidoza-Web/stargazers)
[![GitHub forks](https://img.shields.io/github/forks/vantom-404/Vidoza-Web?style=for-the-badge&logo=github&color=06B6D4&label=FORKS)](https://github.com/vantom-404/Vidoza-Web/network/members)
[![GitHub issues](https://img.shields.io/github/issues/vantom-404/Vidoza-Web?style=for-the-badge&logo=github&color=F59E0B&label=ISSUES)](https://github.com/vantom-404/Vidoza-Web/issues)
[![Last commit](https://img.shields.io/github/last-commit/vantom-404/Vidoza-Web?style=for-the-badge&logo=git&color=10B981)](https://github.com/vantom-404/Vidoza-Web/commits/main)

[**🚀 Live Website**](https://vidoza-web.pages.dev) · [**⌘ Repository**](https://github.com/vantom-404/Vidoza-Web) · [**＋ Feature Request**](https://github.com/vantom-404/Vidoza-Web/issues/new) · [**🐞 Report a Bug**](https://github.com/vantom-404/Vidoza-Web/issues/new)

</div>

---

## Contents

- [About](#-about)
- [Supported platforms](#-supported-platforms)
- [Features](#-features)
- [How it works](#-how-it-works)
- [Technology](#-technology)
- [Architecture](#-architecture)
- [Getting started](#-getting-started)
- [API reference](#-api-reference)
- [Deployment](#-deployment)
- [Security and privacy](#-security-and-privacy)
- [Project structure](#-project-structure)
- [Limitations](#-limitations)
- [Contributing](#-contributing)
- [License](#-license)

## 🌟 About

Vidoza Web turns a supported public media URL into a clear, guided download workflow. Paste a link, let the application identify its platform, analyze the available media, choose the item and quality you need, and download the available result.

The project is built around a focused experience:

- **Arabic-first interface** with right-to-left (RTL) layout.
- **Responsive design** for desktop, tablet, and mobile.
- **Dark visual identity** with Vidoza's black, white, and red brand palette.
- **Platform-aware workflow** that adapts to the media returned by the extraction service.
- **No account credentials required** by the application for its intended public-content workflow.

<div align="center">

**One link. A clear media selection. A simpler download workflow.**

</div>

## 🌐 Supported platforms

The application includes platform detection and dedicated guide pages for the following services:

| Platform | Guide |
| --- | --- |
| Instagram | [Open guide](https://vidoza-web.pages.dev/instagram) |
| Facebook | [Open guide](https://vidoza-web.pages.dev/facebook) |
| X | [Open guide](https://vidoza-web.pages.dev/x) |
| Pinterest | [Open guide](https://vidoza-web.pages.dev/pinterest) |
| Threads | [Open guide](https://vidoza-web.pages.dev/threads) |
| TikTok | [Open guide](https://vidoza-web.pages.dev/tiktok) |
| YouTube | [Open guide](https://vidoza-web.pages.dev/youtube) |
| Snapchat | [Open guide](https://vidoza-web.pages.dev/snapchat) |

> Platform detection does not guarantee that every post, media type, or quality can be extracted. Availability depends on public access, source-platform behavior, and the extraction service.

## ✨ Features

| Area | Capabilities |
| --- | --- |
| **Link detection** | Identify supported platforms from a pasted URL |
| **Media analysis** | Request available media entries and variants from the backend |
| **Quality selection** | Display the formats and qualities actually returned by the source |
| **Media selection** | Select individual media items from supported multi-item posts |
| **Audio and video** | Offer separate media streams when the source exposes them |
| **Batch download** | Package selected media items into a ZIP archive |
| **Session history** | Keep a short, tab-scoped history of recently analyzed links |
| **Shared links** | Accept supported shared URLs through the `?url=` query parameter |
| **Platform guides** | Dedicated SEO-oriented pages for supported platforms |
| **Responsive UI** | Adapt the interface to mobile and desktop screens |
| **Accessibility** | Respect reduced-motion preferences and provide clear interaction states |
| **Legal pages** | Include privacy information and terms of use |

### Download behavior

- The available formats are determined by the extraction response; the interface should not imply qualities that the source did not return.
- When audio and video are exposed as separate streams, the combined selection can download them as separate files.
- The application does **not** claim to merge separate audio and video streams into one playable file.
- Multi-item selection and ZIP creation depend on the media entries successfully returned by the backend.

## 🔄 How it works

1. **Paste a URL** from a supported platform.
2. **Detect the source** using the application's platform definitions.
3. **Analyze the link** through the Cloudflare Pages Worker API.
4. **Review available media** and choose the required item, format, or quality.
5. **Download** the selected media through the validated download endpoint.

## 🧰 Technology

| Layer | Technology | Responsibility |
| --- | --- | --- |
| Frontend | React 18 | Component-based user interface |
| Language | TypeScript 5 | Static typing and maintainable application code |
| Build tooling | Vite 5 | Local development and production builds |
| Styling | Tailwind CSS 3 | Responsive utility-based styling |
| Edge runtime | Cloudflare Pages Functions / Worker | Media analysis and download API |
| Browser storage | sessionStorage | Temporary tab-scoped link history |
| Archive generation | ZIP utility in the frontend | Bundle selected media files |

## 🏗 Architecture

The frontend handles URL recognition, user interaction, result selection, and ZIP packaging. The Worker provides the server-side API boundary for analysis and media delivery.

```mermaid
flowchart TD
    USER[User]
    BROWSER[React + TypeScript UI]
    DETECT[Platform Detection]
    ANALYZE[POST /api/analyse]
    WORKER[Cloudflare Pages Worker]
    EXTRACT[Platform Extraction Handler]
    RESULTS[Media Entries and Variants]
    DOWNLOAD[GET /api/download]
    PROXY[Validated Media Proxy]
    ZIP[ZIP Packaging]
    FILE[Downloaded Files]

    USER --> BROWSER
    BROWSER --> DETECT
    DETECT --> ANALYZE
    ANALYZE --> WORKER
    WORKER --> EXTRACT
    EXTRACT --> RESULTS
    RESULTS --> BROWSER
    BROWSER --> DOWNLOAD
    DOWNLOAD --> WORKER
    WORKER --> PROXY
    PROXY --> FILE
    RESULTS --> ZIP
    ZIP --> FILE
```

### Request lifecycle

| Stage | Component | Responsibility |
| --- | --- | --- |
| 1 | Browser | Accept and validate the submitted URL |
| 2 | Platform registry | Identify the supported source platform |
| 3 | `POST /api/analyse` | Request media analysis |
| 4 | Worker | Process the request and return available media data |
| 5 | Frontend | Render media choices and available variants |
| 6 | `GET /api/download` | Request the selected media through the download proxy |
| 7 | Browser | Save the file or package selected items into ZIP |

## 💻 Getting started

### Prerequisites

- Node.js (current LTS recommended).
- npm.
- A modern browser.

### 1. Clone the repository

```bash
git clone https://github.com/vantom-404/Vidoza-Web.git
cd Vidoza-Web
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the development server

```bash
npm run dev
```

Open the local URL printed by Vite in your terminal.

### Available scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Vite development server |
| `npm run build` | Generate the production frontend in `dist/` |
| `npm run preview` | Preview the production build locally |

## 🔌 API reference

The frontend communicates with the Worker using the following endpoints:

| Method | Endpoint | Purpose |
| --- | --- | --- |
| `POST` | `/api/analyse` | Analyze a supported public URL and return available media entries and variants |
| `GET` | `/api/download` | Deliver a selected media resource through the download proxy |

### Analyze a URL

**Request**

```http
POST /api/analyse
Content-Type: application/json

{
  "url": "https://www.example.com/public-post"
}
```

The example URL is illustrative. The endpoint's actual response contract and validation are implemented in:

- Frontend API client: `src/lib/extraction.ts`
- Worker API implementation: `public/_worker.js`

### Download a media item

The frontend calls `/api/download` with the selected media resource and the parameters expected by the Worker. The Worker is responsible for validating the target and returning the media response.

> Keep the frontend and Worker request/response contracts in sync when changing endpoint parameters or media variant fields.

## 🚀 Deployment

Vidoza Web is designed to be hosted on Cloudflare Pages with its Worker/API functionality deployed as part of the Pages project.

### Cloudflare Pages build settings

| Setting | Value |
| --- | --- |
| Framework preset | Vite |
| Build command | `npm run build` |
| Build output directory | `dist` |

### Production build

```bash
npm run build
npm run preview
```

### Worker deployment note

The API implementation is located in `public/_worker.js`. It must be deployed using the Cloudflare Pages Functions/Worker configuration expected by the project.

**Uploading only the static contents of `dist/` is not sufficient to provide the API endpoints.** Verify that the Worker is active and that both `/api/analyse` and `/api/download` are reachable after deployment.

The repository also contains `deploy.mjs`, a deployment helper that references a Cloudflare executable path specific to its original environment. Review and adapt that script before using it on another operating system; it is not a portable Windows deployment command as currently configured.

## 🛡 Security and privacy

Security is part of the media request flow, not just a frontend concern.

- The intended workflow is for publicly accessible content that the user has permission to access and download.
- The application does not ask users to submit their social-platform passwords.
- Recent link history is stored in `sessionStorage`, is limited to a small number of entries, and is scoped to the browser tab.
- Download requests are routed through the Worker rather than trusting arbitrary client-provided destinations.
- The Worker includes URL and host validation, redirect checks, request limits, and response-size safeguards.
- Security response headers are configured through the Worker and the static `_headers` file.
- Cloudflare Workers do not provide a universal guarantee against every DNS-resolution or network-level destination change; review the current implementation and its threat model before exposing new proxy behavior.

For security-sensitive reports, avoid publishing exploit details in public issues. Use a private disclosure channel with the repository maintainer.

## 🗂 Project structure

Selected repository layout:

```text
Vidoza-Web/
├── public/
│   ├── _worker.js           # Analysis and download API
│   ├── _headers             # Static response headers
│   ├── site.webmanifest     # PWA metadata
│   ├── privacy.html         # Privacy policy
│   └── terms.html           # Terms of use
├── src/
│   ├── App.tsx              # Main React application
│   ├── main.tsx             # Frontend entry point
│   ├── index.css            # Global styles and design tokens
│   ├── components/
│   │   └── PlatformIcon.tsx # Platform icon components
│   └── lib/
│       ├── platforms.ts     # Platform definitions and URL detection
│       ├── extraction.ts    # API client and response validation
│       ├── zip.ts           # ZIP archive generation
│       └── supabase.ts      # Optional Supabase integration
├── supabase/
│   └── migrations/          # Optional database migrations
├── deploy.mjs               # Environment-specific deployment helper
├── index.html               # HTML metadata and SEO
├── package.json
├── tailwind.config.js
└── vite.config.ts
```

This is a selected overview; individual files and implementation details may evolve.

## ⚠️ Limitations and notes

- Source platforms can change their page structure, delivery mechanisms, and access policies at any time.
- Private, restricted, login-protected, or unavailable content is not guaranteed to work.
- CDN media URLs may expire. Re-analyze the original link if a download URL is no longer valid.
- Audio and video may be returned as separate streams; the application does not currently promise automatic muxing into one file.
- A successful platform match does not guarantee successful media extraction.
- Supabase-related files are optional to the main extraction workflow and should not be interpreted as proof that a database-backed feature is active.
- Actual capabilities are determined by the current frontend and Worker implementation, not by platform names or UI labels alone.

## 🤝 Contributing

Contributions, bug reports, and practical feature suggestions are welcome.

1. Fork the repository.
2. Create a focused branch for your change.
3. Keep the Arabic RTL experience and responsive behavior intact.
4. Preserve the frontend/Worker API contract or update both sides together.
5. Test the affected workflow locally.
6. Open a pull request with a clear summary and verification notes.

## 📄 License

No standalone license has been confirmed in the repository. Until a formal license is added, do not assume that the source code is licensed for redistribution or commercial reuse.

---

<div align="center">

### Vidoza Web

**Your media. Your choice. One simple workflow.**

[Live Website](https://vidoza-web.pages.dev) · [GitHub Repository](https://github.com/vantom-404/Vidoza-Web) · [Report an Issue](https://github.com/vantom-404/Vidoza-Web/issues)

<sub>Built with React, TypeScript, Vite, and Cloudflare.</sub>

</div>
