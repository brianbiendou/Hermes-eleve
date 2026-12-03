# Lit l'image du presse-papiers Windows (capture Win+Maj+S, image copiée, ou fichier image copié
# dans l'Explorateur) et l'enregistre en PNG au chemin donné. Écrit OK, AUCUNE ou ERREUR.
param([Parameter(Mandatory = $true)][string]$Sortie)
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
try {
  $image = [System.Windows.Forms.Clipboard]::GetImage()
  if ($image) {
    $image.Save($Sortie, [System.Drawing.Imaging.ImageFormat]::Png)
    [Console]::Out.WriteLine('OK'); exit 0
  }
  foreach ($f in [System.Windows.Forms.Clipboard]::GetFileDropList()) {
    if ($f -match '\.(png|jpe?g|webp|gif|bmp)$') {
      $img = [System.Drawing.Image]::FromFile($f)
      $img.Save($Sortie, [System.Drawing.Imaging.ImageFormat]::Png); $img.Dispose()
      [Console]::Out.WriteLine('OK'); exit 0
    }
  }
  [Console]::Out.WriteLine('AUCUNE')
} catch {
  [Console]::Out.WriteLine('ERREUR ' + $_.Exception.Message)
}
