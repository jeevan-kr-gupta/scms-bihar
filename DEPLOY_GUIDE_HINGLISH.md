# SCMS-Bihar (Children Teaching Centre) — 24×7 Cloud PWA Deploy Guide

Project Folder: `C:\Users\Hi\.gemini\antigravity\scratch\ChildrenTeachingCentre-Cloud`
Target Live URL: **`https://scms-bihar.web.app`** (Free Spark Plan — No Card Required!)

---

## Step 1: Firebase Config Paste Karein
1. Firebase Console (`scms-bihar`) → **Settings >** → **Project settings** → **Your apps** → **`</>` (Web)**
2. Nickname: `scms-web` → **Register app**
3. Copy `apiKey`, `messagingSenderId`, `appId` (etc.) and paste into:
   `public/firebase-config.js`
   *(Ya chat mein paste kar dein — main khud update kar dunga!)*

## Step 2: Authentication ON Check Karein
Firebase Console → **Security >** → **Authentication** → **Sign-in method** → **Email/Password** → **Enable** → **Save**

## Step 3: Live Deploy (Sirf 1 Baar Node.js Install Karke)
1. Install Node.js LTS from https://nodejs.org (ya PowerShell mein: `winget install OpenJS.NodeJS.LTS`)
2. PowerShell mein is folder mein jayein:
   ```powershell
   cd "C:\Users\Hi\.gemini\antigravity\scratch\ChildrenTeachingCentre-Cloud"
   npx -y firebase-tools@latest login
   npx -y firebase-tools@latest deploy --project scms-bihar
   ```
3. Deploy complete hote hi aapka live permanent link ready hai:
   - **`https://scms-bihar.web.app`**

## Step 4: Phone & Laptop Par Install Karein
- **Android Phone:** Chrome mein `https://scms-bihar.web.app` kholein → `⋮` menu → **Add to Home screen**
- **Laptop / PC:** Chrome/Edge mein `https://scms-bihar.web.app` kholein → address bar ke install icon se **Install SCMS-Bihar**
- **LinkedIn:** Apne **Projects / Featured** section mein `https://scms-bihar.web.app` add karein! *(Koi bhi Sign Up karke try karega toh usko apna bilkul alag private coaching dashboard milega — aapka data 100% safe & hidden rahega!)*
