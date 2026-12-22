; ตัวติดตั้งแอปทหารสยามบน Windows (ลงเฉพาะผู้ใช้คนนี้ ไม่ต้องใช้สิทธิ์ผู้ดูแลเครื่อง)
#ifndef Out
  #error build ด้วย scripts/build-windows.mjs
#endif
[Setup]
AppId={{6B1C6E5B-6B0E-4E43-9C2C-7A4F6B2D51A7}
AppName=ทหารสยาม RTA
AppVersion=1.0.0
AppPublisher=ทหารสยาม RTA
AppPublisherURL=https://thaimil-dashboard-f58a.vercel.app/
VersionInfoVersion=1.0.0.0
DefaultDirName={localappdata}\Programs\ThaharnSiam
DisableDirPage=yes
DisableProgramGroupPage=yes
DefaultGroupName=ทหารสยาม RTA
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
SetupIconFile=app.ico
UninstallDisplayIcon={app}\ThaharnSiam.exe
UninstallDisplayName=ทหารสยาม RTA
WizardStyle=modern
Compression=lzma2/max
SolidCompression=yes
CloseApplications=yes
OutputDir={#Out}
OutputBaseFilename=ThaharnSiam-Setup

[Languages]
Name: "th"; MessagesFile: "compiler:Languages\Thai.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"

[Files]
Source: "{#Out}\app\*"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\ทหารสยาม RTA"; Filename: "{app}\ThaharnSiam.exe"
Name: "{userdesktop}\ทหารสยาม RTA"; Filename: "{app}\ThaharnSiam.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\ThaharnSiam.exe"; Description: "{cm:LaunchProgram,ทหารสยาม RTA}"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\ThaharnSiam"
