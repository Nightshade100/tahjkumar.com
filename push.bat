@echo off
rem Publishes tahjkumar.com: gets GitHub's latest changes, then uploads the updated site.
cd /d "%~dp0"
echo Getting the latest changes from GitHub...
git pull --ff-only
if errorlevel 1 goto failed
git add index.html 404.html app.js butterfly.webp src projects push.bat og-image.png sitemap.xml robots.txt favicon.svg favicon.ico apple-touch-icon.png
git commit -m "Update site"
git push
if errorlevel 1 goto failed
echo.
echo Done! Your site will update at https://tahjkumar.com within a minute or two.
echo You can close this window.
pause
exit /b 0

:failed
echo.
echo Something went wrong - take a screenshot of this window and send it to Claude.
pause
exit /b 1
