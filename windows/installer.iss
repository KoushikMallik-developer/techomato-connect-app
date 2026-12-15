; Builds techomato-connect-setup_<version>.exe. Per-user, so no administrator rights are asked for.
; Run: iscc /DAppVersion=0.1.0 installer.iss   (after cargo build --release)
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif

[Setup]
AppId={{6F1D2C3A-7B54-4E0A-9C1E-5A3B8D2F4E71}
AppName=Techomato Connect
AppVersion={#AppVersion}
AppPublisher=Techomato
DefaultDirName={autopf}\Techomato Connect
DefaultGroupName=Techomato Connect
PrivilegesRequired=lowest
OutputDir=.
OutputBaseFilename=techomato-connect-setup_{#AppVersion}
SetupIconFile=assets\logo.ico
UninstallDisplayIcon={app}\techomato-connect.exe
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern
DisableProgramGroupPage=yes
CloseApplications=yes

[Files]
Source: "target\release\techomato-connect.exe"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\Techomato Connect"; Filename: "{app}\techomato-connect.exe"
Name: "{autodesktop}\Techomato Connect"; Filename: "{app}\techomato-connect.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"
; On by default: the app has to be running to notify about messages and huddles. --background starts it in the tray.
Name: "startup"; Description: "Start with Windows, so messages and huddles still notify when the window is closed"

[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Techomato Connect"; ValueData: """{app}\techomato-connect.exe"" --background"; Flags: uninsdeletevalue; Tasks: startup

[Run]
Filename: "{app}\techomato-connect.exe"; Description: "Start Techomato Connect"; Flags: nowait postinstall skipifsilent
; The app starts the installer silently to update itself, then exits: this brings the new version back up.
Filename: "{app}\techomato-connect.exe"; Flags: nowait; Check: Relaunch

[Code]
function Relaunch: Boolean;
begin
  Result := ExpandConstant('{param:relaunch|0}') = '1';
end;
