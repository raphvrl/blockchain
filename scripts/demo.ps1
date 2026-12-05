<#
Prepare la demo OpenBounty en local, avec TON portefeuille MetaMask.

  npm run demo              (depuis la racine du projet)
  npm run demo -- -NoBrowser (ne pas ouvrir le navigateur)

Le script prepare tout ; les votes et les transactions se font a la main
dans MetaMask.

1. lance le noeud Hardhat local (fenetre dediee), sauf s'il tourne deja
2. deploie 5 primes de demonstration
3. lance le frontend en mode MetaMask, sur le premier port libre (5173 par defaut)
4. ouvre le navigateur et affiche l'aide-memoire
#>
param([switch]$NoBrowser)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$rpc = "http://127.0.0.1:8545"

function Test-Rpc {
  try {
    $r = Invoke-RestMethod -Uri $rpc -Method Post -ContentType "application/json" `
      -Body '{"jsonrpc":"2.0","id":1,"method":"eth_chainId","params":[]}' -TimeoutSec 2
    return [bool]$r.result
  } catch {
    return $false
  }
}

function Test-Port($port) {
  return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

function Find-FreePort($start) {
  for ($p = $start; $p -lt $start + 20; $p++) {
    if (-not (Test-Port $p)) { return $p }
  }
  throw "Aucun port libre entre $start et $($start + 19)."
}

function Test-App {
  try {
    Invoke-WebRequest -Uri $appUrl -UseBasicParsing -TimeoutSec 2 | Out-Null
    return $true
  } catch {
    return $false
  }
}

function Wait-Until($test, $label, $seconds) {
  for ($i = 0; $i -lt $seconds; $i++) {
    if (& $test) { return }
    Start-Sleep -Seconds 1
  }
  throw "$label ne repond pas apres $seconds secondes."
}

# 1. Noeud local
if (Test-Rpc) {
  Write-Host "Noeud local deja lance : on le reutilise." -ForegroundColor Cyan
} else {
  Write-Host "Lancement du noeud local (nouvelle fenetre)..." -ForegroundColor Cyan
  Start-Process powershell -WorkingDirectory $root -ArgumentList "-NoExit", "-Command", "npx hardhat node"
  Wait-Until { Test-Rpc } "Le noeud local" 90
}

# 2. Demo (5 primes)
Write-Host "Deploiement de la demo (5 primes)..." -ForegroundColor Cyan
$ErrorActionPreference = "Continue"
$output = (npm run seed:local | Out-String)
$seedExit = $LASTEXITCODE
$ErrorActionPreference = "Stop"
if ($seedExit -ne 0) { throw "Le deploiement de la demo a echoue :`n$output" }

$match = [regex]::Match($output, "OpenBounty \(local\) : (0x[0-9a-fA-F]{40})")
if (-not $match.Success) { throw "Adresse du contrat introuvable dans la sortie du deploiement." }
$address = $match.Groups[1].Value

# 3. Frontend, sur un port libre (un ancien frontend peut encore tourner sur 5173)
$port = Find-FreePort 5173
if ($port -ne 5173) {
  Write-Host "Le port 5173 est deja occupe : le frontend utilise le port $port." -ForegroundColor Yellow
}
$appUrl = "http://localhost:$port"

if (-not (Test-Path "$root\frontend\node_modules")) {
  Write-Host "Installation des dependances du frontend (une seule fois)..." -ForegroundColor Cyan
  npm --prefix frontend install | Out-Null
}

$env:VITE_NETWORK = "local"
$env:VITE_WALLET = "metamask"
$env:VITE_OPENBOUNTY_ADDRESS = $address
Write-Host "Lancement du frontend (nouvelle fenetre)..." -ForegroundColor Cyan
Start-Process powershell -WorkingDirectory "$root\frontend" -ArgumentList "-NoExit", "-Command", "node node_modules/vite/bin/vite.js --port $port --strictPort"
Wait-Until { Test-App } "Le frontend" 60

# 4. Navigateur et aide-memoire
if (-not $NoBrowser) { Start-Process "$appUrl/" }

Write-Host ""
Write-Host "Demo prete. Contrat : $address" -ForegroundColor Green
Write-Host ""
Write-Host "Configuration MetaMask (une seule fois) :" -ForegroundColor Yellow
Write-Host "  1. Ajoute un reseau : nom 'Hardhat local', RPC http://127.0.0.1:8545,"
Write-Host "     chain ID 31337, symbole ETH."
Write-Host "  2. Importe les comptes avec les cles privees affichees dans la fenetre"
Write-Host "     'npx hardhat node' (cles publiques de test, a ne jamais utiliser ailleurs) :"
Write-Host "     compte 0 = createur, compte 1 = validateur, compte 4 = sponsor, compte 6 = developpeur."
Write-Host "  3. Si MetaMask affiche une erreur de nonce apres un redemarrage du noeud :"
Write-Host "     Parametres > Avance > Reinitialiser le compte."
Write-Host ""
Write-Host "Pages a montrer (connecte le bon compte dans MetaMask) :" -ForegroundColor Yellow
Write-Host "  Explorateur                $appUrl/"
Write-Host "  Litige, vote d'un sponsor  $appUrl/bounty/4   (compte 4)"
Write-Host "  Litige, validateur         $appUrl/bounty/4   (compte 1 : pas de vote)"
Write-Host "  Prime attribuee            $appUrl/bounty/2"
Write-Host "  Mon espace (developpeur)   $appUrl/me         (compte 6)"
Write-Host "  Creer une prime            $appUrl/create"
Write-Host ""
Write-Host "Le vote sur la prime #4 reste enregistre : pour rejouer, relance 'npm run demo'."
Write-Host "Pour arreter : ferme les fenetres 'npx hardhat node' et 'vite'."
