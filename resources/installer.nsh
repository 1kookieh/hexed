; The uninstaller asks if it should undo the changes in the game and delete the data (src/main/uninstall.ts).
; An update runs it too, and a silent one has nobody to ask: both leave everything as it is.
; So does one for all users: it runs as an administrator, and the app must not.
!macro customUnInstall
  ${ifNot} ${isUpdated}
  ${andIfNot} ${Silent}
  ${andIf} $installMode != "all"
    ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall'
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Hexed"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.Hexed"
  ${endIf}
!macroend
