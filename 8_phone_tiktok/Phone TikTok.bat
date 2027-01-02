@echo off
rem Starts the dashboard (and the scheduler inside it). Keep this window open:
rem scheduled posts and sessions only happen while it is running.
cd /d "%~dp0"
rem Fetches Google's adb into .\platform-tools if the PC has none (first run only).
py get_adb.py
title Phone TikTok dashboard
py dashboard.py
pause
