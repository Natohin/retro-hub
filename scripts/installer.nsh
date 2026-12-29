!include "${PROJECT_DIR}\release\installer-files.nsh"

; Remplace le "RMDir /r $INSTDIR" standard, a la desinstallation comme a la mise a jour.
!macro customRemoveFiles
  SetOutPath $TEMP
  !insertmacro removeProgramFiles
  Delete "$INSTDIR\${UNINSTALL_FILENAME}"
  ; Sans /r : le dossier ne disparait que s'il est vide.
  RMDir "$INSTDIR"
!macroend
