# SCMS-Bihar — Smart Coaching Management System

**SCMS-Bihar** is a free, cloud-synced, offline-ready Progressive Web App (PWA) designed for coaching centres and tuition teachers in Bihar and across India. It helps teachers manage students, monthly fees, UPI QR receipts, daily attendance registers, offline test results, and Hindi/English parent alerts seamlessly across Android phones and laptops.

- **Live Website:** [https://scms-bihar.web.app](https://scms-bihar.web.app)
- **User Reviews:** [https://scms-bihar.web.app/#reviews](https://scms-bihar.web.app/#reviews)
- **Privacy Policy:** [https://scms-bihar.web.app/privacy.html](https://scms-bihar.web.app/privacy.html)
- **Support Email:** `scmsbihar.support@gmail.com`

---

## Key Features

- **Strict Multi-Account Private Isolation:** Every coaching teacher signs up with their own private workspace (`users/{uid}`) enforced by Cloud Firestore Security Rules.
- **Student & Class Management:** Store student ID, father/mother name, **two parent mobile numbers**, class/batch, admission date, monthly fee, and searchable directory.
- **Auto Monthly Fees & Class-Wise History:** Monthly fees carry forward automatically with custom fee periods, paid/partial/pending status, printable receipts, and class-wise month-by-month fee history.
- **UPI QR Code Receipts (Honest Manual Confirm):** Displays payment QR codes on receipts; scanning alone never marks fees paid — teachers verify and confirm manually.
- **Green / Red Daily Attendance Register:** One-click Present (`P`) / Absent (`A`) buttons, instant absent alert builder, 1–31 monthly attendance register, and UTF-8 CSV export for Excel / OpenOffice Calc.
- **Offline Quizzes, Tests & Results:** Enter marks for offline exams with automatic percentage calculation and customizable performance categories.
- **4-Mode Parent Alerts (WhatsApp & 1-Click SMS):** Auto-build fee reminders, test results, and absent notices in **Hindi (names in English)**, **Only Hindi (Shuddh Hindi)**, **Both (Hindi + English)**, or **English**. Messages open in WhatsApp Click-to-Chat or the device SMS app for teacher review before sending.
- **Daily & Month-Wise Reports:** Track Today's Collection, day-by-day monthly collection history, pending dues, CSV exports, and JSON backups.
- **Public Home Page Reviews & Ratings:** Live Firestore-backed 1–5 star rating, review remarks, sorting, and helpful voting right on the home page.
- **PWA Install & Offline Support:** Installable on Android, iOS, and Windows with Service Worker caching and Firestore local persistence.

---

## Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript (ES Modules), QRCode.js
- **Backend & Cloud:** Firebase Authentication, Cloud Firestore, Firebase Hosting
- **Offline / PWA:** Service Worker (`sw.js`), Web App Manifest (`manifest.json`), Firestore persistent cache
- **Security:** Strict tenant-isolated `firestore.rules` (owner-only `users/{uid}`, schema-validated `public_reviews`, default-deny fallback)

*(Also built alongside a companion offline **Java Swing + SQLite + JDBC** desktop edition as part of a B.Tech CSE project.)*

---

## Project Structure

```text
scms-bihar/
├── public/
│   ├── index.html          # Public landing page, auth, FAQ, reviews & app shell
│   ├── privacy.html        # Privacy policy page
│   ├── styles.css          # Responsive desktop & mobile styling
│   ├── app.js              # Core application logic, Firebase sync & reviews
│   ├── firebase-config.js  # Firebase Web SDK configuration
│   ├── manifest.json       # PWA manifest
│   ├── sw.js               # Service Worker for offline shell caching
│   ├── robots.txt          # Search engine crawling rules
│   ├── sitemap.xml         # Sitemap for Google / Bing indexing
│   └── assets/             # Developer photo & optional support QR
├── firestore.rules         # Strict multi-tenant & public reviews security rules
├── firebase.json           # Firebase Hosting & headers configuration
├── deploy.bat              # One-click deploy script (Windows)
└── DEPLOY_GUIDE_HINGLISH.md
```

---

## Developer & Contact

**Jeevan Kr. Gupta**  
B.Tech CSE (AI & ML) • Batch 2025–2029  
Government Engineering College Jamui (BEU Patna)

- **LinkedIn:** [linkedin.com/in/jeevan-kumar76](https://www.linkedin.com/in/jeevan-kumar76?utm_source=share_via&utm_content=profile&utm_medium=member_android)
- **Instagram:** [@jeevan_kr_gupta](https://www.instagram.com/jeevan_kr_gupta?dmpr=aXJkbzF6cmE0dDM5)
- **Facebook:** [Profile Link](https://www.facebook.com/share/1AK5b5sg31/)
- **Support Email:** `scmsbihar.support@gmail.com`

---

## Optional Support

SCMS-Bihar is free for coaching centres and teachers. If you find it helpful and voluntarily wish to support future development, an optional **Support / Donate** option (`scmsbihar@ybl`) is available inside the app.
