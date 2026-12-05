# Standalone Manual Flow Chart Generator

A public, static flow-chart editor. Anyone can create a chart and download its PDF without signing in or providing a token. The PDF is rendered in the visitor's browser; chart data and PDFs are not uploaded or saved by this site.

## Publish on GitHub Pages

1. Push the repository to GitHub. The deployment workflow publishes the site whenever changes are pushed to `main`.
2. In repository **Settings → Pages**, set the source to **GitHub Actions**.
3. Wait for the **Deploy static site** workflow to complete successfully.
4. Open `https://OWNER.github.io/REPOSITORY/`, replacing the owner and repository with yours.

If your default branch is not `main`, update the branch in `.github/workflows/deploy-pages.yml`.

GitHub Actions is used only to publish the static website. It does not run when visitors create charts or PDFs. The deployment workflow uses GitHub's built-in workflow permissions; visitors do not need GitHub accounts or tokens.

## Local preview

From this folder, run `python -m http.server 8000` and open `http://localhost:8000/`. PDF generation also works in the local preview.

PDFs are downloaded directly to each visitor's device and are not published to GitHub Pages. Flow charts exist only in the open browser page; refreshing or closing it clears the chart.
