' Run a .bat completely hidden (window style 0). ASCII only.
' Usage: wscript launch-hidden.vbs "<bat path>" "<working dir>"
Option Explicit
Dim fso, sh, bat, dirPath
Set fso = CreateObject("Scripting.FileSystemObject")
Set sh = CreateObject("WScript.Shell")
If WScript.Arguments.Count < 1 Then WScript.Quit 1
bat = WScript.Arguments(0)
If WScript.Arguments.Count > 1 Then dirPath = WScript.Arguments(1) Else dirPath = fso.GetParentFolderName(bat)
If dirPath <> "" Then sh.CurrentDirectory = dirPath
sh.Run "cmd /c """ & bat & """", 0, False