; The uninstaller asks if it should undo the changes in the game and delete the data (src/main/uninstall.ts).
; An update runs it too, and a silent one has nobody to ask: both leave everything as it is.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "electron.app.Hexed"
    DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "electron.app.Hexed"
    ${ifNot} ${Silent}
      ExecWait '"$INSTDIR\${APP_EXECUTABLE_FILENAME}" --uninstall'
    ${endIf}
  ${endIf}
!macroend
