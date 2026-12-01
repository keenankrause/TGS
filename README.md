# thegumptionstudio.com

Website for The Gumption Studio. Plain HTML and CSS, no build step, hosted free on GitHub Pages.

## Files

| File | What it is |
|---|---|
| `index.html` | Home |
| `services.html` | Services, add-ons, how I work |
| `work.html` | Case studies |
| `insights.html` | Publications and tools |
| `about.html` | About |
| `contact.html` | Contact |
| `404.html` | Page-not-found |
| `assets/styles.css` | All styling (Ink & Tangerine palette at the top) |
| `assets/site.js` | Mobile menu and scroll effects |
| `assets/logo.svg`, `assets/favicon.svg` | Breakout G mark |
| `CNAME` | Tells GitHub Pages to serve the site at thegumptionstudio.com |
| `.nojekyll` | Tells GitHub to serve the files as they are |

The header and footer are repeated on every page. If you change a nav link, change it in all seven HTML files.

## Publish on GitHub Pages

1. Create a new repository on GitHub (for example `thegumptionstudio`) and upload everything in this folder, including `CNAME` and `.nojekyll`.
2. In the repo, go to **Settings → Pages**. Under **Build and deployment**, choose **Deploy from a branch**, pick `main` and `/ (root)`, and save.
3. At your domain registrar, add these DNS records for `thegumptionstudio.com`:
   - Four **A** records on the root (`@`):
     `185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`
   - One **CNAME** record for `www` pointing to `<your-github-username>.github.io`
4. Back in **Settings → Pages**, check the custom domain shows `thegumptionstudio.com`. Once DNS has propagated (minutes to a few hours), tick **Enforce HTTPS**.

## To update before or after launch

Search the HTML for these comments; each marks a spot ready for content:

- `ENDORSEMENT` (index.html): quote from Arielle or Cindy
- `CAPABILITY STATEMENT` (services.html): download button for the PDF, saved in `assets/`
- `Replace this logo with your portrait` (about.html): drop a photo in `assets/` and swap in the `<img>` line
- `TEMPLATE` (insights.html): copy for each new publication or tool, newest first

Set up the inbox for keenan@thegumptionstudio.com before launch. Every button on the site emails that address.
