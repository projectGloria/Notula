; Registers "Notula" with Windows as an application of its own.
;
; "Notula.exe" is the standalone Electron executable; this script gives it
; the registry presence of a registered editor. Nothing here takes a default
; away from anyone — Windows 10/11 only let the user set defaults (UserChoice
; is hash-protected), so the most an installer can do is offer itself.
;
; Per extension, three things are written (see NotulaExtAdd):
;   1. .ext\OpenWithProgids\<our ProgID>   → listed under "Open with"
;   2. Applications\<exe>\SupportedTypes   → listed when browsing for an app
;   3. Capabilities\FileAssociations       → listed in Settings > Default apps
; plus an "Open with Notula" right-click verb under
; SystemFileAssociations\.ext\shell — consulted whichever app owns the extension,
; so the verb shows on a .json VS Code opens just the same.
;
; SHCTX follows `perMachine: false`, i.e. HKCU — no elevation. On Windows 11
; classic verbs live under "Show more options"; reaching the compact top-level
; menu needs an IExplorerCommand handler in a sparse package.
;
; Keep NotulaExtsForEach in step with `TEXT_EXTENSIONS` in src/shared/textFiles.ts
; — tests/installerVerbs.test.ts fails the build if they drift.

!define NOTULA_NAME "Notula"
!define NOTULA_EXE "Notula.exe"
!define NOTULA_VERB "Notula"
!define NOTULA_PROGID "Notula.Document"
!define NOTULA_CAPS "Software\Notula\Capabilities"
!define NOTULA_APPKEY "Software\Classes\Applications\${NOTULA_EXE}"
!define NOTULA_FOLDER_VERB "Software\Classes\Directory\shell\projectGloria.Notula"

!macro NotulaExtAdd EXT
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\${NOTULA_VERB}" "" "Open with ${NOTULA_NAME}"
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\${NOTULA_VERB}" "Icon" "$INSTDIR\resources\icon.ico"
  ; %1 is quoted so paths with spaces survive.
  WriteRegStr SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\${NOTULA_VERB}\command" "" '"$INSTDIR\${NOTULA_EXE}" "%1"'
  ; Association candidates. Values only — never the extension's default.
  WriteRegStr SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${NOTULA_PROGID}" ""
  WriteRegStr SHCTX "${NOTULA_APPKEY}\SupportedTypes" ".${EXT}" ""
  WriteRegStr SHCTX "${NOTULA_CAPS}\FileAssociations" ".${EXT}" "${NOTULA_PROGID}"
!macroend

!macro NotulaExtRemove EXT
  ; Only our verb's subtree and our value — the .ext and SystemFileAssociations
  ; keys hold other apps' entries, so deleting them whole would vandalise them.
  DeleteRegKey SHCTX "Software\Classes\SystemFileAssociations\.${EXT}\shell\${NOTULA_VERB}"
  DeleteRegValue SHCTX "Software\Classes\.${EXT}\OpenWithProgids" "${NOTULA_PROGID}"
  ; SupportedTypes and Capabilities are ours entirely and go in NotulaAppRemove.
!macroend

!macro NotulaAppAdd
  ; The ProgID every extension above points at: icon and open command.
  WriteRegStr SHCTX "Software\Classes\${NOTULA_PROGID}" "" "Text Document"
  WriteRegStr SHCTX "Software\Classes\${NOTULA_PROGID}\DefaultIcon" "" "$INSTDIR\resources\icon.ico,0"
  WriteRegStr SHCTX "Software\Classes\${NOTULA_PROGID}\shell\open\command" "" '"$INSTDIR\${NOTULA_EXE}" "%1"'
  ; The name "Open with" shows — without it Windows falls back to the exe's
  ; FileDescription, which the registry overrides.
  WriteRegStr SHCTX "${NOTULA_APPKEY}" "FriendlyAppName" "${NOTULA_NAME}"
  WriteRegStr SHCTX "${NOTULA_APPKEY}\DefaultIcon" "" "$INSTDIR\resources\icon.ico,0"
  WriteRegStr SHCTX "${NOTULA_APPKEY}\shell\open\command" "" '"$INSTDIR\${NOTULA_EXE}" "%1"'
  ; Settings > Default apps only lists apps found under RegisteredApplications.
  WriteRegStr SHCTX "${NOTULA_CAPS}" "ApplicationName" "${NOTULA_NAME}"
  WriteRegStr SHCTX "${NOTULA_CAPS}" "ApplicationDescription" "A fast plain-text and code editor."
  WriteRegStr SHCTX "${NOTULA_CAPS}" "ApplicationIcon" "$INSTDIR\resources\icon.ico,0"
  WriteRegStr SHCTX "Software\RegisteredApplications" "${NOTULA_NAME}" "${NOTULA_CAPS}"
!macroend

!macro NotulaAppRemove
  DeleteRegValue SHCTX "Software\RegisteredApplications" "${NOTULA_NAME}"
  DeleteRegKey SHCTX "Software\Notula"
  DeleteRegKey SHCTX "${NOTULA_APPKEY}"
  DeleteRegKey SHCTX "Software\Classes\${NOTULA_PROGID}"
!macroend

; NSIS has no arrays and a compile-time !while loop depends on the bundled
; NSIS version, so the list is spelled out once and both directions walk it by
; passing the per-extension macro in. One list, two consumers, zero parsing.
!macro NotulaExtsForEach PER_EXT
  !insertmacro ${PER_EXT} txt
  !insertmacro ${PER_EXT} text
  !insertmacro ${PER_EXT} log
  !insertmacro ${PER_EXT} md
  !insertmacro ${PER_EXT} markdown
  !insertmacro ${PER_EXT} mdx
  !insertmacro ${PER_EXT} rst
  !insertmacro ${PER_EXT} adoc
  !insertmacro ${PER_EXT} tex
  !insertmacro ${PER_EXT} ini
  !insertmacro ${PER_EXT} cfg
  !insertmacro ${PER_EXT} conf
  !insertmacro ${PER_EXT} config
  !insertmacro ${PER_EXT} properties
  !insertmacro ${PER_EXT} env
  !insertmacro ${PER_EXT} toml
  !insertmacro ${PER_EXT} editorconfig
  !insertmacro ${PER_EXT} json
  !insertmacro ${PER_EXT} json5
  !insertmacro ${PER_EXT} jsonc
  !insertmacro ${PER_EXT} yaml
  !insertmacro ${PER_EXT} yml
  !insertmacro ${PER_EXT} xml
  !insertmacro ${PER_EXT} csv
  !insertmacro ${PER_EXT} tsv
  !insertmacro ${PER_EXT} plist
  !insertmacro ${PER_EXT} svg
  !insertmacro ${PER_EXT} html
  !insertmacro ${PER_EXT} htm
  !insertmacro ${PER_EXT} xhtml
  !insertmacro ${PER_EXT} css
  !insertmacro ${PER_EXT} scss
  !insertmacro ${PER_EXT} sass
  !insertmacro ${PER_EXT} less
  !insertmacro ${PER_EXT} vue
  !insertmacro ${PER_EXT} svelte
  !insertmacro ${PER_EXT} js
  !insertmacro ${PER_EXT} mjs
  !insertmacro ${PER_EXT} cjs
  !insertmacro ${PER_EXT} jsx
  !insertmacro ${PER_EXT} ts
  !insertmacro ${PER_EXT} tsx
  !insertmacro ${PER_EXT} mts
  !insertmacro ${PER_EXT} cts
  !insertmacro ${PER_EXT} py
  !insertmacro ${PER_EXT} pyw
  !insertmacro ${PER_EXT} rb
  !insertmacro ${PER_EXT} go
  !insertmacro ${PER_EXT} rs
  !insertmacro ${PER_EXT} lua
  !insertmacro ${PER_EXT} pl
  !insertmacro ${PER_EXT} php
  !insertmacro ${PER_EXT} r
  !insertmacro ${PER_EXT} c
  !insertmacro ${PER_EXT} h
  !insertmacro ${PER_EXT} cpp
  !insertmacro ${PER_EXT} cc
  !insertmacro ${PER_EXT} cxx
  !insertmacro ${PER_EXT} hpp
  !insertmacro ${PER_EXT} hh
  !insertmacro ${PER_EXT} cs
  !insertmacro ${PER_EXT} java
  !insertmacro ${PER_EXT} kt
  !insertmacro ${PER_EXT} kts
  !insertmacro ${PER_EXT} swift
  !insertmacro ${PER_EXT} scala
  !insertmacro ${PER_EXT} dart
  !insertmacro ${PER_EXT} sql
  !insertmacro ${PER_EXT} graphql
  !insertmacro ${PER_EXT} gql
  !insertmacro ${PER_EXT} proto
  !insertmacro ${PER_EXT} sh
  !insertmacro ${PER_EXT} bash
  !insertmacro ${PER_EXT} zsh
  !insertmacro ${PER_EXT} fish
  !insertmacro ${PER_EXT} ps1
  !insertmacro ${PER_EXT} psm1
  !insertmacro ${PER_EXT} bat
  !insertmacro ${PER_EXT} cmd
  !insertmacro ${PER_EXT} gradle
  !insertmacro ${PER_EXT} cmake
  !insertmacro ${PER_EXT} mk
  !insertmacro ${PER_EXT} make
  !insertmacro ${PER_EXT} dockerfile
  !insertmacro ${PER_EXT} gitignore
  !insertmacro ${PER_EXT} gitattributes
  !insertmacro ${PER_EXT} patch
  !insertmacro ${PER_EXT} diff
!macroend

!macro NotulaShortcutsRemove
  Delete "$DESKTOP\${NOTULA_NAME}.lnk"
  Delete "$SMPROGRAMS\${NOTULA_NAME}.lnk"
!macroend

!macro customInstall
  !insertmacro NotulaShortcutsRemove
  ; Shortcuts target the standalone executable. Icon index 0 is the exe's own icon.
  CreateShortCut "$DESKTOP\${NOTULA_NAME}.lnk" "$INSTDIR\${NOTULA_EXE}" "" "$INSTDIR\resources\icon.ico" 0
  CreateShortCut "$SMPROGRAMS\${NOTULA_NAME}.lnk" "$INSTDIR\${NOTULA_EXE}" "" "$INSTDIR\resources\icon.ico" 0
  !insertmacro NotulaAppAdd
  !insertmacro NotulaExtsForEach NotulaExtAdd
  WriteRegStr SHCTX "${NOTULA_FOLDER_VERB}" "" "Open /w Notula"
  WriteRegStr SHCTX "${NOTULA_FOLDER_VERB}" "Icon" "$INSTDIR\resources\icon.ico"
  WriteRegStr SHCTX "${NOTULA_FOLDER_VERB}\command" "" '"$INSTDIR\${NOTULA_EXE}" "%1"'
  ; SHCNE_ASSOCCHANGED: Explorer caches associations and context menus, so
  ; without this the new app and verb only appear after a sign-out.
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  DeleteRegKey SHCTX "${NOTULA_FOLDER_VERB}"
  !insertmacro NotulaShortcutsRemove
  !insertmacro NotulaExtsForEach NotulaExtRemove
  !insertmacro NotulaAppRemove
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
