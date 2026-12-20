; Remember the language chosen in the installer. The launcher reads this file on start
; and switches to that language once per installation (it compares the file time).
!macro customInstall
  CreateDirectory "$INSTDIR\resources"
  FileOpen $0 "$INSTDIR\resources\installer-language.txt" w
  FileWrite $0 "$LANGUAGE"
  FileClose $0
  WriteRegStr HKCU "Software\KivraLauncher" "InstallerLanguage" "$LANGUAGE"
!macroend
