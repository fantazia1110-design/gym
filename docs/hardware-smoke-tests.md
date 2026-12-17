# Hardware smoke tests / اختبار الأجهزة الفعلية

Run these checks on a Windows desktop with the actual gym camera and USB barcode reader before a release. Automated tests use mocked browser media devices and cannot verify camera drivers, OS privacy settings, focus, lighting, or a physical scanner.

## Camera / الكاميرا

1. Install and launch the packaged Windows app; sign in and open Attendance.
2. Select **Read barcode with camera**. Confirm the camera permission prompt/preview appears, the correct camera can be selected when more than one exists, and no black preview or device error occurs.
3. Present an existing member barcode and then a QR code at normal operating distance and lighting. Confirm each is decoded once, the camera stops after a successful decode, and the attendance result is correct.
4. Close the scanner without decoding; confirm the camera indicator turns off. Reopen it and confirm scanning still works.
5. Deny camera permission and repeat. Confirm the Arabic/English permission guidance appears and manual entry / the USB reader remains available.

## USB barcode reader / قارئ الباركود

1. Connect the scanner in keyboard-wedge mode and focus the attendance lookup input.
2. Scan a known active member code; verify one successful check-in.
3. Scan it again while the member is inside; verify duplicate-open-attendance protection.
4. Scan an unknown, cancelled, and frozen membership code; verify each is rejected with no attendance row created.
5. Repeat with any suffix the scanner is configured to send (Enter/Tab) and confirm it does not submit twice.

Record app version, Windows version, camera/scanner model, permission outcome, tested barcode formats, and pass/fail for each item. This checklist is pending execution on real hardware; no physical device is available in the automated sandbox.
