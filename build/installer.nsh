; 素言安装器的轻量品牌层：保留 electron-builder 的安装逻辑，只调整页面文案与页眉。
; 图片资源由 package-win.cjs 在 stage 阶段生成，避免把设计工具链带进安装包。

!ifndef BUILD_UNINSTALLER
  !define MUI_WELCOMEPAGE_TITLE "欢迎来到素言"
  !define MUI_WELCOMEPAGE_TEXT "把灵感安顿好，顺手把好看的图也带回家。素言会把本地提示词、图片和设置稳稳放在你的电脑里。"
  !define MUI_DIRECTORYPAGE_TEXT_TOP "给素言挑个小窝"
  !define MUI_DIRECTORYPAGE_TEXT_DESTINATION "素言会住在这个文件夹里"
  !define MUI_INSTFILESPAGE_FINISHHEADER_TEXT "安顿完成，开始收集灵感吧"
  !define MUI_INSTFILESPAGE_FINISHHEADER_SUBTEXT "小书架已经摆好，下一步就可以打开素言。"
!else
  !define MUI_PAGE_HEADER_TEXT "正在替素言收拾行李"
  !define MUI_PAGE_HEADER_SUBTEXT "很快就好，重要素材请记得提前导出备份。"
  !define MUI_UNWELCOMEPAGE_TITLE "要和素言暂时告别吗？"
  !define MUI_UNWELCOMEPAGE_TEXT "如果只是想升级，直接安装新版本就好，不必先卸载。确定要离开的话，下一步就开始收拾。"
  !define MUI_UNFINISHPAGE_TITLE "素言已经收拾好啦"
  !define MUI_UNFINISHPAGE_TEXT "这次先告别到这里。安装目录和其中的本地数据已经移除，重要素材请在卸载前导出备份。"
!endif

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customFinishPage
  !define MUI_FINISHPAGE_TITLE "安顿完成，开始收集灵感吧"
  !define MUI_FINISHPAGE_TEXT "素言已经准备好，去看看你的新小书架吧。"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "安装好啦，打开素言"
  !define MUI_FINISHPAGE_RUN_FUNCTION "SuyanStartApp"

  Function SuyanStartApp
    ${if} ${isUpdated}
      StrCpy $1 "--updated"
    ${else}
      StrCpy $1 ""
    ${endif}
    ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !insertmacro MUI_PAGE_FINISH
!macroend

!macro customUnWelcomePage
  !insertmacro MUI_UNPAGE_WELCOME
!macroend

!ifndef BUILD_UNINSTALLER
  !macro SuyanRunDataProtection mode
    nsExec::ExecToStack /TIMEOUT=120000 '"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoLogo -NoProfile -NonInteractive -ExecutionPolicy Bypass -File "$PLUGINSDIR\suyan-data-protection.ps1" -Mode ${mode} -Journal "$PLUGINSDIR\suyan-data-protection.txt" -InstallRoot "$INSTDIR" -PreviousInstall "$suyanPreviousInstall" -PreviousPerUserInstall "$suyanPreviousPerUserInstall"'
    Pop $suyanDataExit
    Pop $suyanDataOutput
  !macroend

  !macro customHeader
    Var suyanPreviousInstall
    Var suyanPreviousPerUserInstall
    Var suyanDataExit
    Var suyanDataOutput

    ; This hidden section runs before electron-builder invokes the old uninstaller.
    Section "-Protect existing SuYan data"
      ${if} ${Silent}
      ${andIf} $hasPerMachineInstallation == "1"
      ${andIfNot} ${UAC_IsAdmin}
        ; The elevated installer instance handles the actual upgrade.
        Goto suyanDataSectionEnd
      ${endif}
      InitPluginsDir
      File /oname=$PLUGINSDIR\suyan-data-protection.ps1 "${BUILD_RESOURCES_DIR}\installer-data-protection.ps1"
      ReadRegStr $suyanPreviousInstall SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" InstallLocation
      StrCpy $suyanPreviousPerUserInstall ""
      ${if} $installMode == "all"
      ${orIf} ${Silent}
      ${andIf} $hasPerMachineInstallation == "1"
        ReadRegStr $suyanPreviousInstall HKLM "${INSTALL_REGISTRY_KEY}" InstallLocation
        ReadRegStr $suyanPreviousPerUserInstall HKCU "${INSTALL_REGISTRY_KEY}" InstallLocation
      ${endif}
      !insertmacro SuyanRunDataProtection protect
      ${if} $suyanDataExit != "0"
        MessageBox MB_ICONSTOP|MB_OK "安装已中止。请退出素言并检查旧目录中的数据。$\r$\n$suyanDataOutput" /SD IDOK
        SetErrorLevel 3
        Quit
      ${endif}
      suyanDataSectionEnd:
    SectionEnd

    Function .onGUIEnd
      IfFileExists "$PLUGINSDIR\suyan-data-protection.txt" 0 +2
      !insertmacro SuyanRestoreDataOnExit
    FunctionEnd
  !macroend

  !macro SuyanRestoreDataOnExit
    !insertmacro SuyanRunDataProtection restore
  !macroend

  !macro customPageAfterChangeDir
    !define MUI_PAGE_HEADER_TEXT "正在把灵感一件件搬进来"
    !define MUI_PAGE_HEADER_SUBTEXT "请稍等，素言正在整理自己的小书架。"
  !macroend

  !macro customInstall
    !insertmacro SuyanRunDataProtection restore
    ${if} $suyanDataExit != "0"
      MessageBox MB_ICONSTOP|MB_OK "资料恢复未完成。原数据保存在旧安装目录旁的 .suyan-upgrade-data 目录。$\r$\n$suyanDataOutput" /SD IDOK
      SetErrorLevel 4
      Quit
    ${endif}
    FileOpen $0 "$INSTDIR\.suyan-install-kind" w
    FileWrite $0 "installer"
    FileClose $0
    ; 安装页底部状态在文件复制完成后仍给出一条更有温度的反馈。
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $0 $0 1000
    SendMessage $0 ${WM_SETTEXT} 0 "STR:素言已经把灵感安顿好啦。"
  !macroend
!else
  !macro customUnInstall
    Delete "$INSTDIR\.suyan-install-kind"
    FindWindow $0 "#32770" "" $HWNDPARENT
    GetDlgItem $0 $0 1000
    SendMessage $0 ${WM_SETTEXT} 0 "STR:正在替素言收拾行李，请稍等。"
  !macroend
!endif
