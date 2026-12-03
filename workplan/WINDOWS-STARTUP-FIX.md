# Windows startup repair

| Step | Status | Evidence |
| --- | --- | --- |
| Diagnose packaged startup | Complete | React19.3.0 / ReactDOM19.3.1 mismatch confirmed in installed modules and shipped JS; React error527 present |
| Correct dependency/runtime packaging | Complete | React and ReactDOM pinned19.3.0; Windows GUI subsystem; renderer startup regression |
| Validate, compile and inspect actual UI | Complete | 10 tests, typecheck, lint, fmt, native build; frozen offline dependency install; real WebView screenshot and accessibility confirm rendered content and native Denied status |
| Replace distributable and hashes | Complete | Corrected EXE and ZIP replaced; hashes refreshed |

The earlier process responsiveness smoke did not establish that React rendered. This regression requires renderer execution and actual frontend content verification.

New EXE SHA256: `9ca29939a28c8c51537eaaf12312b2fbb4236f440c0e58154841501020cc37b4`. PE subsystem verified as Windows GUI (2), including this development profile. Native Tauri build passed in 1m14s.

The packaged EXE was launched from `dist/alpha`; real WebView capture confirmed Host controls, Session status, Denied, desktop observation and local controls. The user also supplied a screenshot of the rendered corrected interface. The first attempted Refresh accessibility click was outside the scrolled viewport and was rejected; no successful button interaction is claimed. Existing LAN/input/video limitations remain unchanged.

Android APK preserved: SHA256 `0a8938876df17bc0c51e2eabb70d603d643e71eba1fcb3f3e58084e7d8c84f49`.

Corrected ZIP SHA256: `5b10a27ea2ffe450aa58d0f33014a17c6a482881c1a7ba3fb643834ba0365a05`.
