# Ponte scontrini Don Basilico: riceve dal CRM (nel browser di questo PC) e parla con il registratore Custom in XML.
# Gira sul PC che usa il CRM, nella stessa rete della cassa. La password resta solo su questo PC, cifrata da Windows.
#
#   configura.cmd          -> chiede indirizzo, utente e password della cassa
#   prova-collegamento.cmd -> legge lo stato della cassa, NON emette niente
#   scontrino-di-prova.cmd -> emette uno scontrino VERO da 1 centesimo (chiede conferma)
#   avvia-ponte.cmd        -> da tenere aperto mentre si lavora
param(
  [switch]$Configura,
  [switch]$Cerca,
  [switch]$Prova,
  [switch]$ScontrinoDiProva,
  [switch]$Pos,
  [switch]$Installa,
  [string]$Cartella = "$env:LOCALAPPDATA\DonBasilico\ponte",
  [int]$Porta = 8765,
  [string]$Origine = "https://don-basilico-crm.vercel.app"
)
$ErrorActionPreference = "Stop"
[System.Net.ServicePointManager]::Expect100Continue = $false

$fileConfig = Join-Path $Cartella "config.json"
$fileRegistro = Join-Path $Cartella "registro.jsonl"
if (-not (Test-Path $Cartella)) { New-Item -ItemType Directory -Force $Cartella | Out-Null }

# ---------- cerca la cassa sulla rete (non manda comandi e non usa la password) ----------
function Find-Cassa {
  $prefissi = @(Get-NetIPAddress -AddressFamily IPv4 |
    Where-Object { $_.IPAddress -notlike "127.*" -and $_.IPAddress -notlike "169.254.*" } |
    ForEach-Object { $_.IPAddress -replace '\.\d+$', '' } | Select-Object -Unique)
  if (-not $prefissi) { Write-Host "Questo PC non e collegato a nessuna rete." -ForegroundColor Red; return }
  $trovate = @()
  foreach ($prefisso in $prefissi) {
    Write-Host "Cerco la cassa sulla rete $prefisso.x ..."
    $prove = foreach ($n in 1..254) {
      $client = New-Object System.Net.Sockets.TcpClient
      [pscustomobject]@{ ip = "$prefisso.$n"; client = $client; attesa = $client.ConnectAsync("$prefisso.$n", 80) }
    }
    Start-Sleep -Milliseconds 2500
    foreach ($prova in $prove) {
      $aperta = $prova.attesa.Status -eq "RanToCompletion"
      $prova.client.Close()
      if (-not $aperta) { continue }
      $req = [System.Net.HttpWebRequest]::Create("http://$($prova.ip)/xml/printer.htm")
      $req.Timeout = 3000; $req.Proxy = $null; $req.KeepAlive = $false
      try { $req.GetResponse().Close() }
      catch {
        $errore = $_.Exception
        if ($errore.InnerException) { $errore = $errore.InnerException }
        if ($errore.Response -and $errore.Response.Headers["WWW-Authenticate"] -match "Login for XML") { $trovate += $prova.ip }
      }
    }
  }
  if ($trovate) {
    foreach ($ip in $trovate) { Write-Host "`nCASSA TROVATA all'indirizzo: $ip" -ForegroundColor Green }
    Write-Host "Scrivi questo indirizzo quando apri configura.cmd"
  } else {
    Write-Host "`nNessuna cassa trovata. Controlla che sia accesa e sulla stessa rete di questo PC." -ForegroundColor Red
  }
}
if ($Cerca) { Find-Cassa; return }

# ---------- configurazione ----------
function Set-ConfigPonte {
  Write-Host "Configurazione del registratore (Invio = valore tra parentesi)"
  $ip = Read-Host "Indirizzo IP della cassa (192.168.1.250)"
  if (-not $ip) { $ip = "192.168.1.250" }
  $utente = Read-Host "Utente (la matricola della cassa, es. 96IKN...)"
  $sicura = Read-Host "Password della cassa (non si vede mentre scrivi)" -AsSecureString
  $reparto = Read-Host "Numero del reparto (1)"
  if (-not $reparto) { $reparto = "1" }
  $pos = Read-Host "Codice del pagamento POS sulla cassa (3 = carta)"
  if (-not $pos) { $pos = "3" }
  [pscustomobject]@{
    ip = $ip.Trim(); utente = $utente.Trim(); password = (ConvertFrom-SecureString $sicura)
    reparto = $reparto.Trim(); idIva = ""; pagamentoPos = $pos.Trim()
  } | ConvertTo-Json | Set-Content -Path $fileConfig -Encoding UTF8
  Write-Host "Salvato in $fileConfig"
}

function Get-ConfigPonte {
  if (-not (Test-Path $fileConfig)) { Write-Host "Manca la configurazione: apri prima configura.cmd" -ForegroundColor Red; Start-Sleep 8; exit 1 }
  return (Get-Content -Raw -Path $fileConfig | ConvertFrom-Json)
}

# ---------- cassa ----------
$fileDiario = Join-Path $PSScriptRoot "diario.txt"
function Add-Diario([string]$testo) {
  try { Add-Content -Path $fileDiario -Value "$((Get-Date).ToString('yyyy-MM-dd HH:mm:ss.fff'))  $($testo -replace '\s*\r?\n\s*', ' ')" -Encoding UTF8 } catch {}
}
function Send-Cassa([string]$corpo, [int]$attesaMs = 30000) {
  Add-Diario "INVIO    $corpo"
  try { $ricevuto = Send-CassaRete $corpo $attesaMs }
  catch { Add-Diario "ERRORE   $($_.Exception.Message)"; throw }
  Add-Diario "RISPOSTA $ricevuto"
  return $ricevuto
}
function Send-CassaRete([string]$corpo, [int]$attesaMs) {
  $xml = '<?xml version="1.0" encoding="utf-8"?>' + "`n" + $corpo
  $sicura = ConvertTo-SecureString $cfg.password
  $chiara = (New-Object System.Net.NetworkCredential("", $sicura)).Password
  $coppia = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes("$($cfg.utente):$chiara"))
  $req = [System.Net.HttpWebRequest]::Create("http://$($cfg.ip)/xml/printer.htm")
  $req.Method = "POST"
  $req.ContentType = "text/plain"
  $req.Timeout = $attesaMs
  $req.ReadWriteTimeout = $attesaMs
  $req.KeepAlive = $false
  $req.Proxy = $null
  $req.Headers.Add("Authorization", "Basic $coppia")
  $byte = [Text.Encoding]::UTF8.GetBytes($xml)
  $req.ContentLength = $byte.Length
  $flusso = $req.GetRequestStream()
  $flusso.Write($byte, 0, $byte.Length)
  $flusso.Close()
  $risposta = $req.GetResponse()
  try {
    $lettore = New-Object IO.StreamReader($risposta.GetResponseStream())
    return $lettore.ReadToEnd()
  } finally { $risposta.Close() }
}

# La risposta si legge in modo tollerante: il manuale mostra esempi con virgolette non sempre regolari.
function Read-Risposta([string]$testo) {
  $v = @{ ok = ($testo -match 'success\s*=\s*"?\s*true'); codice = ""; fp = ""; numero = ""; chiusura = "" }
  if ($testo -match 'status\s*=\s*"?\s*([^"\s/>]+)') { $v.codice = $Matches[1] }
  if ($testo -match '<fpStatus>\s*(\d+)') { $v.fp = $Matches[1] }
  if ($testo -match '<fiscalDoc>\s*(\d+)') { $v.numero = $Matches[1] }
  if ($testo -match '<nClose>\s*(\d+)') { $v.chiusura = $Matches[1] }
  $v.ultimo = ""; $v.passo = 0
  if ($testo -match '<lastCommand>\s*(\w+)') { $v.ultimo = $Matches[1] }
  if ($testo -match '<receiptStep>\s*(\d+)') { $v.passo = [int]$Matches[1] }
  return $v
}

function Get-StatoCassa {
  $testo = Send-Cassa "<printerCommand>`n <queryPrinterStatus></queryPrinterStatus>`n</printerCommand>" 8000
  return Read-Risposta $testo
}

# Scontrino chiuso ma non espulso (passo 5): manca il comando di taglio/espulsione. Non stampa documenti.
function Test-DaEspellere($stato) { return ($stato.fp.StartsWith("1") -and $stato.passo -ge 5) }
function Invoke-Espulsione {
  $comandi = @(
    "<printerFiscalReceipt>`n<partialCut></partialCut>`n</printerFiscalReceipt>",
    "<printerFiscalReceipt>`n<directIO command=`"3013`"></directIO>`n</printerFiscalReceipt>",
    "<printerFiscalReport>`n<directIO command=`"3013`"></directIO>`n</printerFiscalReport>"
  )
  foreach ($comando in $comandi) {
    try {
      $r = Read-Risposta (Send-Cassa $comando 15000)
      if ($r.ok -and $r.fp -and -not $r.fp.StartsWith("1")) { return $true }
      Start-Sleep -Milliseconds 500
      if (-not (Get-StatoCassa).fp.StartsWith("1")) { return $true }
    } catch {}
  }
  return $false
}

function ConvertTo-Descrizione([string]$testo) {
  $scomposto = ([string]$testo).Normalize([Text.NormalizationForm]::FormD)
  $pulito = ($scomposto -replace '\p{Mn}', '') -replace '[^\x20-\x7E]', ''
  $pulito = ($pulito -replace 'TOTALE', 'TOT.').Trim()
  if ($pulito.Length -gt 22) { $pulito = $pulito.Substring(0, 22) }
  if (-not $pulito) { $pulito = "Prodotto" }
  return [System.Security.SecurityElement]::Escape($pulito)
}

function New-XmlScontrino($dati) {
  $extra = ""
  if ($cfg.reparto) { $extra += " department=`"$([int]$cfg.reparto)`"" }
  if ($cfg.idIva) { $extra += " idVat=`"$([int]$cfg.idIva)`"" }
  $r = New-Object System.Collections.Generic.List[string]
  $r.Add("<printerFiscalReceipt>")
  $r.Add("<beginFiscalReceipt></beginFiscalReceipt>")
  foreach ($riga in $dati.righe) {
    $r.Add("<printRecItem description=`"$(ConvertTo-Descrizione $riga.descrizione)`" unitPrice=`"$([int]$riga.centesimi)`"$extra></printRecItem>")
  }
  if ([int]$dati.sconto -gt 0) {
    $r.Add("<printRecSubtotalAdjustment adjustmentType=`"3`" description=`"Sconto`" amount=`"$([int]$dati.sconto)`"></printRecSubtotalAdjustment>")
  }
  # Conto diviso in parti uguali: piu pagamenti sullo stesso scontrino.
  $pagamenti = @($dati.pagamenti | Where-Object { $_ })
  if ($dati.metodo -ne "misto" -or -not $pagamenti) { $pagamenti = @([pscustomobject]@{ metodo = $dati.metodo; centesimi = $dati.totale }) }
  foreach ($p in $pagamenti) {
    if ($p.metodo -eq "pos") { $tipo = [int]$cfg.pagamentoPos; $nome = "Pagamento elettronico" }
    else { $tipo = 1; $nome = "Contanti" }
    $r.Add("<printRecTotal description=`"$nome`" payment=`"$([int]$p.centesimi)`" paymentType=`"$tipo`"></printRecTotal>")
  }
  $r.Add("<endFiscalReceiptCut></endFiscalReceiptCut>")
  $r.Add("</printerFiscalReceipt>")
  return ($r -join "`n")
}

# ---------- registro: una riga per ogni cambiamento, vale l'ultima ----------
$registro = @{}
function Add-Voce([string]$id, [string]$stato, [string]$numero = "", [string]$messaggio = "") {
  $voce = [pscustomobject]@{ ordineId = $id; stato = $stato; numero = $numero; messaggio = $messaggio; quando = (Get-Date).ToString("s") }
  Add-Content -Path $fileRegistro -Value ($voce | ConvertTo-Json -Compress) -Encoding UTF8
  $registro[$id] = $voce
  return $voce
}
function Import-Registro {
  if (-not (Test-Path $fileRegistro)) { return }
  foreach ($linea in (Get-Content -Path $fileRegistro -Encoding UTF8)) {
    try { $v = $linea | ConvertFrom-Json; if ($v.ordineId) { $registro[$v.ordineId] = $v } } catch {}
  }
  # Rimasto a meta (PC spento mentre stampava): non si sa se e uscito, lo decide una persona.
  foreach ($id in @($registro.Keys)) {
    if ($registro[$id].stato -eq "in_corso") { Add-Voce $id "controlla" "" "Interrotto mentre stampava: guarda sulla cassa" | Out-Null }
  }
}

function Invoke-Scontrino($dati) {
  $id = [string]$dati.ordineId
  $prima = $registro[$id]
  if ($prima -and ($prima.stato -eq "emesso" -or $prima.stato -eq "rider")) { return $prima }
  if ($prima -and $prima.stato -eq "controlla") { return $prima }

  # Il conto deve tornare al centesimo: righe - sconto = totale.
  $somma = 0
  foreach ($riga in $dati.righe) {
    if ([int]$riga.centesimi -le 0) { return (Add-Voce $id "errore" "" "Riga con importo non valido") }
    $somma += [int]$riga.centesimi
  }
  if (-not $dati.righe -or [int]$dati.totale -le 0 -or [int]$dati.sconto -lt 0 -or ($somma - [int]$dati.sconto) -ne [int]$dati.totale) {
    return (Add-Voce $id "errore" "" "Il conto delle righe non torna con il totale: scontrino non inviato")
  }
  if (@("contanti", "pos", "misto") -notcontains $dati.metodo) { return (Add-Voce $id "errore" "" "Manca il tipo di pagamento") }
  if ($dati.metodo -eq "misto") {
    $versato = 0
    foreach ($p in $dati.pagamenti) {
      if (@("contanti", "pos") -notcontains $p.metodo -or [int]$p.centesimi -le 0) { return (Add-Voce $id "errore" "" "Pagamento non valido") }
      $versato += [int]$p.centesimi
    }
    if ($versato -ne [int]$dati.totale) { return (Add-Voce $id "errore" "" "I pagamenti non tornano con il totale: scontrino non inviato") }
  }

  try { $stato = Get-StatoCassa }
  catch { return (Add-Voce $id "errore" "" "La cassa non risponde: $($_.Exception.Message)") }
  if (-not $stato.ok) { return (Add-Voce $id "errore" "" "La cassa segnala un errore (codice $($stato.codice))") }
  if ((Test-DaEspellere $stato) -and (Invoke-Espulsione)) { $stato = Get-StatoCassa }
  for ($n = 0; $n -lt 3 -and $stato.fp.StartsWith("1"); $n++) {
    Start-Sleep -Seconds 2
    try { $stato = Get-StatoCassa } catch { break }
  }
  if ((Test-DaEspellere $stato) -and (Invoke-Espulsione)) { $stato = Get-StatoCassa }
  if ($stato.fp.StartsWith("1")) {
    return (Add-Voce $id "errore" "" "La cassa sta ancora chiudendo lo scontrino precedente: chiudi il cassetto e riprova")
  }

  Add-Voce $id "in_corso" | Out-Null
  try {
    $risposta = Read-Risposta (Send-Cassa (New-XmlScontrino $dati))
  } catch {
    return (Add-Voce $id "controlla" "" "La cassa non ha confermato: guarda se lo scontrino e uscito")
  }
  if ($risposta.ok) {
    $numero = $risposta.numero
    if ($risposta.chiusura -and $numero) { $numero = "$($risposta.chiusura)-$numero" }
    return (Add-Voce $id "emesso" $numero)
  }

  # La cassa di Chieti (29/12) esegue tutto fino alla chiusura e poi risponde errore -1: lo scontrino e fatto.
  # Passo 3 o oltre = il pagamento e stato accettato e lo scontrino si sta chiudendo.
  if ($risposta.ultimo -eq "endFiscalReceiptCut" -and $risposta.passo -ge 3 -and $risposta.passo -le 7) {
    try {
      for ($n = 0; $n -lt 25; $n++) {
        $dopo = Get-StatoCassa
        if (-not $dopo.fp.StartsWith("1")) { break }
        if (Test-DaEspellere $dopo) { Invoke-Espulsione | Out-Null; break }
        Start-Sleep -Milliseconds 200
      }
    } catch {}
    return (Add-Voce $id "emesso" "")
  }

  # Altra risposta di errore: lo scontrino puo essere uscito lo stesso (visto a Chieti il 29/12). Mai proporre di rifarlo da soli.
  try {
    Start-Sleep -Seconds 4
    if ((Get-StatoCassa).fp.StartsWith("1")) {
      Send-Cassa "<printerFiscalReceipt>`n<printRecVoid description=`"Annullato`"></printRecVoid>`n<endFiscalReceiptCut></endFiscalReceiptCut>`n</printerFiscalReceipt>" | Out-Null
      if ((Get-StatoCassa).fp.StartsWith("1")) { return (Add-Voce $id "controlla" "" "Scontrino rimasto aperto sulla cassa (errore $($risposta.codice))") }
    }
  } catch {}
  return (Add-Voce $id "controlla" "" "La cassa ha risposto con un errore ($($risposta.codice)): guarda se lo scontrino e uscito")
}

# ---------- chiusura fiscale giornaliera ----------
# La cassa invia da sola i corrispettivi all'Agenzia dopo la chiusura: qui si ordina la chiusura e si legge l'esito.
$fileChiusure = Join-Path $Cartella "chiusure.jsonl"

# La serata finisce alle 5 del mattino, come nel CRM: una chiusura fatta dopo mezzanotte vale per la sera prima.
function Get-Serata([datetime]$quando) { return $quando.AddHours(-5).ToString("yyyyMMdd") }

function Get-ChiusuraDiStasera {
  if (-not (Test-Path $fileChiusure)) { return $null }
  # Ogni tentativo ha il suo orario e vale la sua ultima riga; quelli rifiutati dalla cassa non contano.
  $perOrario = [ordered]@{}
  foreach ($linea in (Get-Content -Path $fileChiusure -Encoding UTF8)) {
    try { $v = $linea | ConvertFrom-Json; if ($v.quando) { $perOrario[[string]$v.quando] = $v } } catch {}
  }
  $c = @($perOrario.Values) | Where-Object { $_.stato -ne "annullata" } | Sort-Object quando | Select-Object -Last 1
  if (-not $c) { return $null }
  if ((Get-Serata ([datetime]$c.quando)) -ne (Get-Serata (Get-Date))) { return $null }
  if ($c.stato -eq "in_corso") { $c.stato = "controlla"; $c.messaggio = "Interrotta: guarda sulla cassa se la chiusura e uscita" }
  return $c
}

function Add-Chiusura([string]$stato, [string]$quando, [string]$invio = "", [string]$messaggio = "") {
  $c = [pscustomobject]@{ stato = $stato; quando = $quando; invio = $invio; messaggio = $messaggio }
  Add-Content -Path $fileChiusure -Value ($c | ConvertTo-Json -Compress) -Encoding UTF8
  return $c
}

# Fra i file delle chiusure di quel giorno conta quello con il numero piu alto: il nome della riga dice com'e andato l'invio.
function Get-Invio([datetime]$quando) {
  try {
    $testo = Send-Cassa "<printerCommand>`n <getZReports date=`"$($quando.ToString('yyyyMMdd'))`"></getZReports>`n</printerCommand>" 8000
  } catch { return "sconosciuto" }
  $migliore = -1; $tipo = ""
  foreach ($m in [regex]::Matches($testo, '<(zReport(?:Exp|NoResp|Fail)?)>[^<]*_Z(\d+)\.xml\s*</')) {
    if ([int]$m.Groups[2].Value -gt $migliore) { $migliore = [int]$m.Groups[2].Value; $tipo = $m.Groups[1].Value }
  }
  switch -CaseSensitive ($tipo) {
    "zReport" { return "inviata" }
    "zReportFail" { return "fallita" }
    "zReportNoResp" { return "in_attesa" }
    "zReportExp" { return "in_attesa" }
    default { return "sconosciuto" }
  }
}

function Invoke-Chiusura([bool]$forza) {
  $prima = Get-ChiusuraDiStasera
  if ($prima -and -not $forza) { return $prima }
  $adesso = (Get-Date).ToString("s")
  $errore = { param($m) [pscustomobject]@{ stato = "errore"; quando = $adesso; invio = ""; messaggio = $m } }
  try { $stato = Get-StatoCassa }
  catch { return (& $errore "La cassa non risponde: $($_.Exception.Message)") }
  if (-not $stato.ok) { return (& $errore "La cassa segnala un errore (codice $($stato.codice))") }
  if ($stato.fp.StartsWith("1")) { return (& $errore "C'e uno scontrino aperto sulla cassa: chiudilo e riprova") }

  Add-Chiusura "in_corso" $adesso | Out-Null
  try {
    $risposta = Read-Risposta (Send-Cassa "<printerFiscalReport>`n<printZReport description=`"`"></printZReport>`n</printerFiscalReport>" 90000)
  } catch {
    return (Add-Chiusura "controlla" $adesso "" "La cassa non ha confermato: guarda se la chiusura e uscita")
  }
  if (-not $risposta.ok) {
    return (Add-Chiusura "controlla" $adesso "" "La cassa ha risposto con un errore ($($risposta.codice)): guarda se la chiusura e uscita")
  }
  return (Add-Chiusura "fatta" $adesso "in_attesa")
}

$script:ultimoControllo = [datetime]::MinValue
function Get-ChiusuraAggiornata {
  $c = Get-ChiusuraDiStasera
  if ($c -and $c.stato -eq "fatta" -and $c.invio -ne "inviata" -and ((Get-Date) - $script:ultimoControllo).TotalSeconds -ge 30) {
    $script:ultimoControllo = Get-Date
    $nuovo = Get-Invio ([datetime]$c.quando)
    if ($nuovo -ne $c.invio) { $c = Add-Chiusura "fatta" (([datetime]$c.quando).ToString("s")) $nuovo }
  }
  return $c
}

# ---------- risposte al browser ----------
function Write-Risposta($contesto, [int]$codice, $oggetto) {
  $res = $contesto.Response
  $res.StatusCode = $codice
  $res.Headers.Add("Access-Control-Allow-Origin", $Origine)
  $res.Headers.Add("Vary", "Origin")
  if ($null -ne $oggetto) {
    $byte = [Text.Encoding]::UTF8.GetBytes(($oggetto | ConvertTo-Json -Depth 5 -Compress))
    $res.ContentType = "application/json; charset=utf-8"
    $res.ContentLength64 = $byte.Length
    $res.OutputStream.Write($byte, 0, $byte.Length)
  }
  $res.Close()
}

function Invoke-Richiesta($contesto) {
  $req = $contesto.Request
  # Solo il CRM puo comandare la cassa: qualsiasi altra pagina aperta su questo PC viene rifiutata.
  if ($req.Headers["Origin"] -ne $Origine) { $contesto.Response.StatusCode = 403; $contesto.Response.Close(); return }
  if ($req.HttpMethod -eq "OPTIONS") {
    $contesto.Response.Headers.Add("Access-Control-Allow-Methods", "GET, POST")
    $contesto.Response.Headers.Add("Access-Control-Allow-Headers", "Content-Type")
    $contesto.Response.Headers.Add("Access-Control-Allow-Private-Network", "true")
    Write-Risposta $contesto 204 $null
    return
  }
  $percorso = $req.Url.AbsolutePath
  $dati = $null
  if ($req.HttpMethod -eq "POST") {
    if ([string]$req.ContentType -notlike "application/json*") { Write-Risposta $contesto 415 @{ messaggio = "Solo JSON" }; return }
    $lettore = New-Object IO.StreamReader($req.InputStream, [Text.Encoding]::UTF8)
    $dati = $lettore.ReadToEnd() | ConvertFrom-Json
    if ($percorso -ne "/chiusura" -and [string]$dati.ordineId -notmatch '^[0-9a-fA-F-]{36}$') { Write-Risposta $contesto 400 @{ messaggio = "Ordine non valido" }; return }
  }
  switch ("$($req.HttpMethod) $percorso") {
    "GET /registro" { Write-Risposta $contesto 200 ([pscustomobject]@{ voci = @($registro.Values) }) }
    "POST /scontrino" {
      $voce = Invoke-Scontrino $dati
      Write-Host "$(Get-Date -Format HH:mm:ss) ordine #$($dati.numero): $($voce.stato) $($voce.numero) $($voce.messaggio)"
      Write-Risposta $contesto 200 $voce
    }
    "POST /rider" {
      $voce = $registro[[string]$dati.ordineId]
      if (-not $voce -or $voce.stato -eq "errore" -or $voce.stato -eq "controlla") { $voce = Add-Voce $dati.ordineId "rider" }
      Write-Risposta $contesto 200 $voce
    }
    "POST /esito" {
      $voce = $registro[[string]$dati.ordineId]
      if ($voce -and $voce.stato -eq "controlla") {
        if ($dati.uscito -eq $true) { $voce = Add-Voce $dati.ordineId "emesso" "" "Confermato a mano" }
        else { $voce = Add-Voce $dati.ordineId "errore" "" "Non era uscito" }
      }
      Write-Risposta $contesto 200 $voce
    }
    "GET /chiusura" { Write-Risposta $contesto 200 ([pscustomobject]@{ chiusura = (Get-ChiusuraAggiornata) }) }
    "POST /chiusura" {
      $c = Invoke-Chiusura ($dati.forza -eq $true)
      Write-Host "$(Get-Date -Format HH:mm:ss) chiusura fiscale: $($c.stato) $($c.messaggio)"
      Write-Risposta $contesto 200 $c
    }
    default { Write-Risposta $contesto 404 @{ messaggio = "Non trovato" } }
  }
}

# ---------- avvio ----------
if ($Configura) { Set-ConfigPonte; return }

if ($Installa) {
  $avvio = [Environment]::GetFolderPath("Startup")
  $collegamento = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path $avvio "Ponte scontrini.lnk"))
  $collegamento.TargetPath = Join-Path $PSScriptRoot "avvia-ponte.cmd"
  $collegamento.WorkingDirectory = $PSScriptRoot
  $collegamento.WindowStyle = 7
  $collegamento.Save()
  Write-Host "Fatto: il ponte partira da solo all'accensione del PC."
  return
}

$cfg = Get-ConfigPonte

if ($Prova) {
  Write-Host "Chiedo lo stato alla cassa $($cfg.ip) (non viene stampato niente)..."
  try {
    $testo = Send-Cassa "<printerCommand>`n <queryPrinterStatus></queryPrinterStatus>`n</printerCommand>" 8000
    Write-Host ""
    Write-Host $testo
    $stato = Read-Risposta $testo
    if (Test-DaEspellere $stato) {
      Write-Host "`nLa cassa e ferma sull'ultimo scontrino: provo a sbloccarla (non stampa nessun documento)..." -ForegroundColor Yellow
      if (Invoke-Espulsione) { Write-Host "CASSA SBLOCCATA" -ForegroundColor Green }
      else { Write-Host "Non si e sbloccata: mandami il file diario" -ForegroundColor Red }
    }
    if ($stato.ok) { Write-Host "`nCOLLEGAMENTO OK" -ForegroundColor Green }
    else { Write-Host "`nLa cassa risponde ma segnala un errore" -ForegroundColor Yellow }
  } catch {
    Write-Host "`nNON RISPONDE: $($_.Exception.Message)" -ForegroundColor Red
  }
  return
}

if ($ScontrinoDiProva) {
  $come = "contanti"; if ($Pos) { $come = "pos" }
  Write-Host "ATTENZIONE: esce uno scontrino FISCALE VERO da 0,01 euro, pagamento $($come.ToUpper()) (va poi annullato)." -ForegroundColor Yellow
  if (([string](Read-Host "Scrivi SI per emetterlo")).Trim() -ne "SI") { Write-Host "Annullato, non ho stampato niente. Per stamparlo va scritto SI." -ForegroundColor Red; return }
  Import-Registro
  $dati = [pscustomobject]@{
    ordineId = [guid]::NewGuid().ToString(); metodo = $come; sconto = 0; totale = 1
    righe = @([pscustomobject]@{ descrizione = "Prova collegamento"; centesimi = 1 })
  }
  $voce = Invoke-Scontrino $dati
  Write-Host "`nRisultato: $($voce.stato) $($voce.numero) $($voce.messaggio)"
  return
}

Import-Registro
$server = New-Object System.Net.HttpListener
$server.Prefixes.Add("http://localhost:$Porta/")
try { $server.Start() }
catch { Write-Host "Non riesco a partire: il ponte e gia aperto? ($($_.Exception.Message))" -ForegroundColor Red; Start-Sleep 8; exit 1 }
Write-Host "Ponte scontrini acceso. Lascia questa finestra aperta (puoi ridurla a icona)."
while ($server.IsListening) {
  $attesa = $server.GetContextAsync()
  while (-not $attesa.Wait(500)) {}
  try { Invoke-Richiesta $attesa.Result }
  catch {
    Write-Host "Errore: $($_.Exception.Message)" -ForegroundColor Red
    try { Write-Risposta $attesa.Result 500 @{ messaggio = "Errore del ponte" } } catch {}
  }
}
