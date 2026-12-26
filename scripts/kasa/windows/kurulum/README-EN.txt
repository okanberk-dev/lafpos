AsilPOS (Windows)
=================

WHAT WAS INSTALLED
- Server: runs in the background by itself when Windows starts (Task Scheduler: "LafPOS Sunucu"). Tablets can
  connect even if nobody signs in to Windows. If it stops, it starts again within a few seconds.
- Till screen: "AsilPOS Kasa" on the desktop. The till opens full screen (Chrome, or Edge if there is no Chrome;
  no address bar) and receipts go to the default printer without a preview. Opening it again brings the same
  window to the front. When you close it, it stays closed; open it again with AsilPOS Kasa. The customer display
  stays on.
  If the till screen crashes, it opens again by itself within half a minute.
  To keep the window from opening by itself during maintenance: Admin › Network access › This computer ›
  15-minute maintenance break.
- The web installer (AsilPOS-Kur.cmd) and the installer file (AsilPOS-Kurulum.exe) install the same program;
  either one can repair or update what the other installed.
- Data: C:\ProgramData\LafPOS (database, daily backups, settings, server log). Updating and removing AsilPOS
  don’t touch this folder. Only administrators can open it.

FIRST START
- With a setup link the till connects to its branch by itself; the language, currency and tax come with it.
- The sample PINs on the sign-in screen (Owner 1897, Manager 2468, Till 1111, Waiter 2222, Bar 3333) are known
  to everyone. Change them in Admin › Staff before you start selling.
- Make the receipt printer (80 mm) the default printer in Windows.
- On a new installation till computer mode starts switched on (see below): screen and sleep, network card power
  saving, notifications and wallpaper are set by themselves. If the mode is off, choose "Turn off the display:
  Never" in the power settings and turn off power saving on the network card (Device Manager › Network adapters ›
  the card › Properties › Power Management › clear "Allow the computer to turn off this device to save power");
  otherwise Windows turns the card off when idle and the tablets lose the connection for a moment. The setup
  already turns off sleep, hibernation and suspending USB devices (printer, touchscreen) while plugged in.
- Signing in to Windows automatically is optional: Start › netplwiz, clear "Users must enter a user name and
  password to use this computer" and enter the password in the Windows window. AsilPOS doesn’t store your password.

TILL COMPUTER MODE
- Admin › Settings and backup › Till computer mode: a single switch. While it is on, this computer has the AsilPOS
  wallpaper (with the branch name) and lock screen and the "AsilPOS Kasa" power plan (the screen and computer stay
  on while plugged in), the network card doesn’t sleep, Windows Update doesn’t restart the computer during opening
  hours, the screen saver and Windows notifications are off, programs open without a delay at sign-in, swiping
  from the edge of a touchscreen is off, and the on-screen keyboard appears when there is no keyboard.
- Each item can be switched off separately. "Restore previous settings" puts everything back as it was before the
  mode; removing AsilPOS does the same. Your files and other programs aren’t touched.
- It starts switched on for a new installation and off for an updated one: an update never changes Windows settings
  by itself.

TABLETS AND PHONES (on the branch network)
- Address: http://<IP address of this computer>:4000
  Admin › Network access shows the address and a QR code; scan it with the tablet’s camera.
- Nothing needs to be installed. On an iPad or iPhone, Safari › Share › Add to Home Screen opens it like an app,
  without an address bar. On Android, browser menu › Add to Home screen only adds a shortcut (it opens with the
  address bar); a full app needs https. In AsilPOS, person button › Add to home screen explains the steps too.
- Give this computer a fixed IP address in the router (DHCP reservation); otherwise the address changes over time.

LIVE ACCESS FROM OUTSIDE (OVER THE INTERNET)
- Install Tailscale on this computer and on your phone, and sign in to the same account on both:
  https://tailscale.com/download
- On the phone, open the remote address shown in Admin › Network access. What you see updates at the same moment
  as the screens in the branch.
- Don’t open AsilPOS to the internet with port forwarding on the router.

SETTINGS (website, Asil admin panel, payment device)
- Start › AsilPOS › AsilPOS settings: ayarlar.env opens in Notepad. Save it (Ctrl+S); within a few seconds the
  server restarts by itself with the new settings.
- Server log: Start › AsilPOS › Server log.

UPDATES
- By itself: AsilPOS checks for a new version every 3 minutes, downloads it and installs it only while the day is
  closed (after end of day). A copy of the database is made first
  (C:\ProgramData\LafPOS\backups\lafpos-guncelleme-...). If the new version doesn’t start, the old one comes back.
  Status: Admin › Settings and backup › Version and updates.
- To switch it off, add the line ASILPOS_GUNCELLEME=kapali to AsilPOS settings.
- By hand: run the latest setup file again. A copy of the database is made first, then the server starts with the
  new version.

WHAT THE SETUP ASKS
- Only the Windows question whether the app may make changes to your device (Yes). The rest happens by itself: the
  desktop shortcut, the till screen when you sign in to Windows and no sleep while plugged in are part of every
  installation. At the end the till screen opens and the setup window closes.
- If the day is open, it asks whether to install now anyway (AsilPOS is closed for about a minute during setup).
  If the database can’t be copied, it asks whether to continue without a copy (rare).
- Right after the setup AsilPOS checks for a newer version; if there is one, it downloads it and installs it while
  the day is closed (not if automatic updates are switched off).
- If this computer already has a newer AsilPOS, nothing is changed. If another AsilPOS setup is running, it says so
  and stops.
- If the setup is interrupted, the old version comes back and the server starts again; your data stays.

WITHOUT INTERNET
- Selling, payments and receipts work without internet. Records for the Asil admin panel, the website and AsilPOS
  Uzaktan wait ("No internet · N pending") and are sent once when the internet is back ("Pending records sent").

IF THE SETUP DOESN’T OPEN
- On the "Windows protected your PC" warning choose More info › Run anyway.
- On Windows 11, if Smart App Control (Windows Security › App & browser control) is on, unsigned files are blocked;
  you need to switch it off or wait for a signed version.

REMOVING ASILPOS
- Settings › Apps › AsilPOS › Uninstall. Your data and backups aren’t deleted. The Windows settings changed by till
  computer mode go back to what they were first.

IF YOU INSTALLED IT WITH GIT BEFORE
- Installing with git (kur.ps1) is for developers only; a branch uses this setup.
- Remove the old automatic start first (scripts\kasa\windows\kur.ps1 -Kaldir) and restart the computer.
- Create the folder C:\ProgramData\LafPOS and copy lafpos.db, lafpos.db-wal (if there is one), secret.key and
  uploads from the old data folder into it, then run this setup. lafpos.db-wal holds the latest sales, so a copy
  without it can be incomplete; without secret.key the old PINs don’t work.
