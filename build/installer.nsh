; GYMORA Arabic installer copy and contrast defaults.
; Electron-builder includes this file before the assisted installer pages are declared.
!include LogicLib.nsh
!ifndef MUI_RTL
  !define MUI_RTL
!endif
!define /redef MUI_BGCOLOR "F6F8F4"
!define /redef MUI_TEXTCOLOR "17231A"
!define /redef MUI_DIRECTORYPAGE_TEXT_TOP "اختر مجلد تثبيت GYMORA، ويمكنك تغييره قبل المتابعة."
!define /redef MUI_DIRECTORYPAGE_TEXT_DESTINATION "مجلد التثبيت:"
!define /redef MUI_DIRECTORYPAGE_TEXT_BROWSE "استعراض..."

!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "الخطوة ١ من ٤: مرحبًا بك"
  !define MUI_WELCOMEPAGE_TEXT "سيثبت هذا المعالج GYMORA على جهازك. أغلق البرامج الأخرى قبل المتابعة، ثم اضغط «التالي»."
  !insertmacro MUI_PAGE_WELCOME
  !define MUI_PAGE_HEADER_TEXT "الخطوة ٢ من ٤: اختر مجلد التثبيت"
  !define MUI_PAGE_HEADER_SUBTEXT "حدّد المكان الذي سيُثبّت فيه GYMORA."
!macroend

!macro customPageAfterChangeDir
  !define MUI_PAGE_HEADER_TEXT "الخطوة ٣ من ٤: جارٍ تثبيت GYMORA"
  !define MUI_PAGE_HEADER_SUBTEXT "يرجى الانتظار حتى يكتمل التثبيت."
!macroend

Function StartApp
  ${if} ${isUpdated}
    StrCpy $1 "--updated"
  ${else}
    StrCpy $1 ""
  ${endif}
  ${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
FunctionEnd

!macro customFinishPage
  !define MUI_FINISHPAGE_TITLE "الخطوة ٤ من ٤: اكتمل تثبيت GYMORA"
  !define MUI_FINISHPAGE_TEXT "تم تثبيت GYMORA بنجاح. يمكنك تشغيله الآن. ✓"
  !define MUI_FINISHPAGE_BUTTON "إنهاء"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "تشغيل GYMORA الآن"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
  !insertmacro MUI_PAGE_FINISH
!macroend
