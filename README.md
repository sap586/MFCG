# Standalone Flow Chart Generator

A public, static flow-chart editor. Anyone can create a chart manually or convert pasted source code into an editable flow chart, then download its PDF without signing in or providing a token. Conversion and PDF rendering happen in the visitor's browser; source code, chart data, and PDFs are not uploaded or saved by this site.

## Convert code to a flow chart

Paste a function or code block and select **Convert code & replace chart**. The converter recognizes common brace-based control flow: `if`/`else`, `while`, `for`, `do`/`while`, and `switch`/`case`/`default`. It is intended for C, C++, Java, JavaScript, and similar syntax; it does not compile or execute the code, and it does not model language-specific semantics. Generated steps and conditions can be edited and rearranged before finishing and downloading the chart. Conversion replaces the current chart.

The converter runs locally and accepts source up to 1,000,000 characters. It groups straight-line statements into chart steps and limits generated charts to 1,500 steps so they remain usable in the browser. Oversized charts are tiled across multiple PDF pages (up to 500); very large charts may need to be split into functions or smaller sections.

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
