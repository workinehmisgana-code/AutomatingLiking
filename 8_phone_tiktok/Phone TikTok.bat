@echo off
rem Starts the dashboard (and the scheduler inside it). Keep this window open:
rem scheduled posts and sessions only happen while it is running.
cd /d "%~dp0"
title Phone TikTok dashboard
py dashboard.py
pause
