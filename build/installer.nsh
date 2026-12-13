; GYMORA | جيمورا NSIS setup — Arabic UI with the app's dark-professional palette.
; This include is loaded before MUI2.nsh.
!ifndef MUI_BGCOLOR
  !define MUI_BGCOLOR "090B08"
!endif
!ifndef MUI_TEXTCOLOR
  !define MUI_TEXTCOLOR "F3F5ED"
!endif
!ifndef MUI_HEADER_TEXT_COLOR
  !define MUI_HEADER_TEXT_COLOR "F3F5ED"
!endif

!define MUI_WELCOMEPAGE_TITLE "مرحباً بك في إعداد GYMORA | جيمورا"
!define MUI_WELCOMEPAGE_TEXT "سيتم تثبيت نظام إدارة ناديك بأمان.$\r$\n$\r$\nاختر مجلد التثبيت في الخطوة التالية. لن تُحذف بيانات النادي أو النسخ الاحتياطية."
!define MUI_DIRECTORYPAGE_TEXT_TOP "اختر مجلد التثبيت. اترك المسار المقترح لتحديث النسخة الحالية."
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "مجلد التثبيت:"
!define MUI_FINISHPAGE_TITLE "اكتمل تثبيت GYMORA | جيمورا"
!define MUI_FINISHPAGE_TEXT "تم تثبيت البرنامج بنجاح. يمكنك تشغيله الآن."
!define MUI_FINISHPAGE_RUN_TEXT "تشغيل GYMORA | جيمورا"

!macro customHeader
  !ifndef BUILD_UNINSTALLER
    Caption "تثبيت GYMORA | جيمورا"
  !else
    Caption "إزالة GYMORA | جيمورا"
  !endif
!macroend
