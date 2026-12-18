@echo off
rem Mở Edit AI Video trên Windows:
rem   studio.cmd                         mở app desktop Edit AI Video (không chạy Edge, không cửa sổ đen)
rem   studio.cmd <thư mục dự án>         mở dự án
rem   studio.cmd --new <video.mp4>       tạo dự án từ video thô
rem   studio.cmd --browser               mở theo kiểu server + trình duyệt như cũ
chcp 65001 >nul
title Edit AI Video
set "HERE=%~dp0"
set "AVSH=%AVS_HOME%"
if "%AVSH%"=="" set "AVSH=%USERPROFILE%\.ai-video-studio"
where node >nul 2>nul || (echo Chưa có Node.js. Chạy install.cmd trước. & pause & exit /b 1)
if exist "%HERE%node_modules\electron\dist\electron.exe" (
  if /i "%~1"=="--browser" goto browser
  start "" "%HERE%node_modules\electron\dist\electron.exe" "%HERE%." %*
  exit /b 0
)
:browser
node "%HERE%studio\server.mjs" %* --open
if errorlevel 1 pause
