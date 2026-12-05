# Standalone Manual Flow Chart Generator

This folder is intended to become the root of a new GitHub repository. The web page builds a flow chart, sends its data to GitHub Actions, compiles the TeX source with XeLaTeX, deploys the resulting PDF to GitHub Pages, and starts a direct PDF download. Flowchart data and generated files are not committed to the repository.

## Set up the new repository

1. Copy the contents of this folder into the root of the new repository.
2. In `flowchart.js`, replace `OWNER/REPOSITORY` with the new GitHub repository name. If the default branch is not `main`, update `branch` to match.
3. In repository **Settings → Pages**, set the build and deployment source to **GitHub Actions**.
4. Create a fine-grained personal access token for this repository with **Actions: Read and write** permission. The page asks for this token each session and does not store it.
5. Push the files to the default branch, open the repository's GitHub Pages URL, enter the token, create a flow chart, and select **Compile & download PDF**.

The browser polls the matching workflow run. When TeX compilation and the Pages deployment finish, it fetches the published PDF and downloads it. If the browser blocks the automatic download, use the displayed **Download PDF** link.

Generated PDFs are public while deployed on GitHub Pages. Each new build deploys the site with its newly generated PDF; this standalone version does not keep a catalog or archive previous PDFs. The new repository needs internet access to use GitHub Actions and GitHub Pages.

## Local preview

From this folder, run `python -m http.server 8000` and open `http://localhost:8000/` to preview the page. Use the deployed GitHub Pages URL to compile and download PDFs; local preview does not host the generated PDF.
