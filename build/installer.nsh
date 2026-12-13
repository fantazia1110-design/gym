; HERO GYM NSIS setup — dark charcoal and green, matching the application.
; electron-builder loads this include before MUI2.nsh.
!ifndef MUI_BGCOLOR
  !define MUI_BGCOLOR "090B08"
!endif
!ifndef MUI_TEXTCOLOR
  !define MUI_TEXTCOLOR "C7F500"
!endif
!ifndef MUI_DIRECTORYPAGE_BGCOLOR
  !define MUI_DIRECTORYPAGE_BGCOLOR "151A16"
!endif
!ifndef MUI_DIRECTORYPAGE_TEXTCOLOR
  !define MUI_DIRECTORYPAGE_TEXTCOLOR "C7F500"
!endif
!ifndef MUI_INSTFILESPAGE_COLORS
  !define MUI_INSTFILESPAGE_COLORS "C7F500 090B08"
!endif

!define MUI_WELCOMEPAGE_TITLE "مرحباً بك في إعداد HERO GYM"
!define MUI_WELCOMEPAGE_TEXT "سيتم تثبيت نظام إدارة ناديك بأمان.$\r$\n$\r$\nاختر مجلد التثبيت في الخطوة التالية. لن تُحذف بيانات النادي أو النسخ الاحتياطية."
!define MUI_DIRECTORYPAGE_TEXT_TOP "اختر مجلد التثبيت. اترك المسار المقترح لتحديث النسخة الحالية."
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "مجلد التثبيت:"
!define MUI_FINISHPAGE_TITLE "اكتمل تثبيت HERO GYM"
!define MUI_FINISHPAGE_TEXT "تم تثبيت البرنامج بنجاح. يمكنك تشغيله الآن."
!define MUI_FINISHPAGE_RUN_TEXT "تشغيل HERO GYM"

!include "nsDialogs.nsh"

; The main installer dialog background is shared by MUI pages. Native Windows
; navigation buttons retain their standard hover and keyboard-focus feedback.
Function .onGUIInit
  SetCtlColors $HWNDPARENT "" "${MUI_BGCOLOR}"
FunctionEnd

; Add a branded, user-visible developer information page after folder selection.
!macro customPageAfterChangeDir
  Page custom devInfoPageCreate devInfoPageLeave
!macroend

Function devInfoPageCreate
  nsDialogs::Create 1018
  Pop $0
  ${If} $0 == error
    Abort
  ${EndIf}

  ; Keep the entire custom page in the same charcoal palette as the installer.
  SetCtlColors $HWNDPARENT "" "${MUI_BGCOLOR}"

  ${NSD_CreateLabel} 18u 20u 300u 24u "معلومات المطور"
  Pop $1
  SetCtlColors $1 "C7F500" "${MUI_BGCOLOR}"
  CreateFont $2 "Segoe UI" 15 700
  SendMessage $1 ${WM_SETFONT} $2 0

  ${NSD_CreateLabel} 18u 58u 300u 20u "HOSSAM KHLAF"
  Pop $1
  SetCtlColors $1 "F3F5ED" "${MUI_BGCOLOR}"
  CreateFont $2 "Segoe UI" 11 700
  SendMessage $1 ${WM_SETFONT} $2 0

  ${NSD_CreateLabel} 18u 86u 300u 20u "01155338254"
  Pop $1
  SetCtlColors $1 "C7F500" "${MUI_BGCOLOR}"
  CreateFont $2 "Segoe UI" 11 700
  SendMessage $1 ${WM_SETFONT} $2 0

  ${NSD_CreateLabel} 18u 125u 300u 42u "شكراً لاختيارك HERO GYM. تابع إلى الخطوة التالية لبدء التثبيت.$\r$\nThank you for choosing HERO GYM."
  Pop $1
  SetCtlColors $1 "B8C3BA" "${MUI_BGCOLOR}"

  nsDialogs::Show
FunctionEnd

Function devInfoPageLeave
FunctionEnd

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Caption "تثبيت HERO GYM"
  !else
    Caption "إزالة HERO GYM"
  !endif
!macroend
