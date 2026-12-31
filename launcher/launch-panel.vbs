Option Explicit
Dim dir, sh, url, http, ok
dir = "D:\xiongmao-qq-bot"
Set sh = CreateObject("WScript.Shell")
url = "http://127.0.0.1:3210/"
ok = False
On Error Resume Next
Set http = CreateObject("WinHttp.WinHttpRequest.5.1")
http.SetTimeouts 1000, 1000, 1000, 1000
http.Open "GET", url, False
http.Send
If Err.Number = 0 Then ok = True
Err.Clear
If Not ok Then
  sh.CurrentDirectory = dir
  sh.Run "node """ & dir & "\launcher\server.mjs""", 0, False
  WScript.Sleep 2500
End If
On Error GoTo 0
sh.Run url, 1, False
WScript.Quit 0
