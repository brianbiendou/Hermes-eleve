# Raccourci global Ctrl+Alt+M pendant une prise d'atelier : pose un marqueur d'étape même quand
# la fenêtre active est Blender ou le terminal. On passe par RegisterHotKey (API Windows officielle) :
# seul ce raccourci est réservé, aucune autre touche n'est lue.
Add-Type @"
using System;
using System.Runtime.InteropServices;
public static class RaccourciOrchestrateur {
  [StructLayout(LayoutKind.Sequential)]
  public struct MSG { public IntPtr hwnd; public uint message; public IntPtr wParam; public IntPtr lParam; public uint time; public int x; public int y; }
  [DllImport("user32.dll")] public static extern bool RegisterHotKey(IntPtr hWnd, int id, uint fsModifiers, uint vk);
  [DllImport("user32.dll")] public static extern bool UnregisterHotKey(IntPtr hWnd, int id);
  [DllImport("user32.dll")] public static extern int GetMessage(out MSG lpMsg, IntPtr hWnd, uint min, uint max);
}
"@
$MOD_ALT = 0x1; $MOD_CONTROL = 0x2; $MOD_NOREPEAT = 0x4000; $VK_M = 0x4D; $WM_HOTKEY = 0x0312
if (-not [RaccourciOrchestrateur]::RegisterHotKey([IntPtr]::Zero, 1, ($MOD_CONTROL -bor $MOD_ALT -bor $MOD_NOREPEAT), $VK_M)) {
  [Console]::Out.WriteLine('OCCUPE'); [Console]::Out.Flush(); exit 1
}
[Console]::Out.WriteLine('PRET'); [Console]::Out.Flush()
$msg = New-Object RaccourciOrchestrateur+MSG
try {
  while ([RaccourciOrchestrateur]::GetMessage([ref]$msg, [IntPtr]::Zero, 0, 0) -gt 0) {
    if ($msg.message -eq $WM_HOTKEY) { [Console]::Out.WriteLine('ETAPE'); [Console]::Out.Flush() }
  }
} finally {
  [RaccourciOrchestrateur]::UnregisterHotKey([IntPtr]::Zero, 1) | Out-Null
}
