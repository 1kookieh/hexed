; The languages of the app (src/core/text.ts): its code, and its number in Windows. The "do" macro runs for each one.
!macro eachLanguage do
  !insertmacro ${do} "en" 1033
  !insertmacro ${do} "pt-BR" 1046
  !insertmacro ${do} "es" 3082
  !insertmacro ${do} "es-419" 3082
  !insertmacro ${do} "fr" 1036
  !insertmacro ${do} "de" 1031
  !insertmacro ${do} "pl" 1045
  !insertmacro ${do} "tr" 1055
  !insertmacro ${do} "ru" 1049
  !insertmacro ${do} "zh-CN" 2052
  !insertmacro ${do} "ko" 1042
  !insertmacro ${do} "ja" 1041
!macroend
!macro fromInstaller code id
  ${if} $LANGUAGE = ${id}
    StrCpy $appLanguage "${code}"
  ${endIf}
!macroend
!macro toInstaller code id
  ${if} $appLanguage == "${code}"
    StrCpy $LANGUAGE ${id}
  ${endIf}
!macroend
!macro fromSettings code id
  ${if} $1 == ' "language": "${code}",$\n'
    StrCpy $appLanguage "${code}"
  ${endIf}
!macroend

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Var appLanguage
    LangString chooseLanguage 1033 "Choose your language."
    LangString chooseLanguage 1046 "Escolha o seu idioma."
    LangString chooseLanguage 3082 "Elige tu idioma."
    LangString chooseLanguage 1036 "Choisissez votre langue."
    LangString chooseLanguage 1031 "Wähle deine Sprache."
    LangString chooseLanguage 1045 "Wybierz swój język."
    LangString chooseLanguage 1055 "Dilinizi seçin."
    LangString chooseLanguage 1049 "Выберите язык."
    LangString chooseLanguage 2052 "请选择语言。"
    LangString chooseLanguage 1042 "언어를 선택하세요."
    LangString chooseLanguage 1041 "言語を選択してください。"

    Function askLanguage
      ; First the language of Windows. The Spanish of Spain has two numbers, and any other one is es-419 (languageFor).
      StrCpy $appLanguage "en"
      !insertmacro eachLanguage fromInstaller
      ${if} $appLanguage == "es-419"
        System::Call "kernel32::GetUserDefaultUILanguage() i .r0"
        IntOp $0 $0 & 0xFFFF
        ${if} $0 = 1034
        ${orIf} $0 = 3082
          StrCpy $appLanguage "es"
        ${endIf}
      ${endIf}

      ; Then the one that the app has, when it was here before.
      ReadEnvStr $1 APPDATA
      ClearErrors
      FileOpen $0 "$1\${PRODUCT_FILENAME}\settings.json" r
      ${ifNot} ${Errors}
        ${do}
          ClearErrors
          FileRead $0 $1
          ${if} ${Errors}
            ${exitDo}
          ${endIf}
          !insertmacro eachLanguage fromSettings
        ${loop}
        FileClose $0
      ${endIf}

      StrCpy $LANGUAGE $appLanguage
      LangDLL::LangDialog "${PRODUCT_NAME}" "$(chooseLanguage)" A \
        "English" "en" \
        "Português (Brasil)" "pt-BR" \
        "Español (España)" "es" \
        "Español (Latinoamérica)" "es-419" \
        "Français" "fr" \
        "Deutsch" "de" \
        "Polski" "pl" \
        "Türkçe" "tr" \
        "Русский" "ru" \
        "简体中文" "zh-CN" \
        "한국어" "ko" \
        "日本語" "ja" \
        ""
      Pop $appLanguage
      ${if} $appLanguage == "cancel"
        Abort
      ${endIf}
      !insertmacro eachLanguage toInstaller
    FunctionEnd
  !endif
!macroend

!macro customInit
  ${if} ${UAC_IsInnerInstance}
    ; An installation for all users starts again as an administrator. The question was already answered.
    !insertmacro UAC_AsUser_GetGlobalVar $appLanguage
    !insertmacro eachLanguage toInstaller
  ${elseIfNot} ${Silent}
    Call askLanguage
  ${endIf}
!macroend

; Hexed is for one person: it changes the builds of their Steam account. So nobody is asked about all users, except where
; it is already installed that way.
!macro customInstallMode
  ${if} $hasPerMachineInstallation != "1"
    StrCpy $isForceCurrentInstall "1"
  ${endIf}
!macroend

; The app reads it once (src/main/store.ts). An update is silent: it asks nothing and writes nothing.
!macro customInstall
  ${if} $appLanguage != ""
    FileOpen $0 "$INSTDIR\language.txt" w
    FileWrite $0 $appLanguage
    FileClose $0
  ${endIf}
!macroend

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
