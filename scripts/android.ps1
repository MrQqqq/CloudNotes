[CmdletBinding()]
param([switch]$CreateSigningKey)
$ErrorActionPreference='Stop'
$project=(Resolve-Path -LiteralPath (Join-Path $PSScriptRoot '..')).Path
$homeDir=if($env:CLOUDNOTES_BUILD_HOME){$env:CLOUDNOTES_BUILD_HOME}else{Split-Path -Parent $project}
$jdk=if($env:JAVA_HOME){$env:JAVA_HOME}else{(Get-ChildItem -Path (Join-Path $homeDir 'toolchain\jdk*') -Directory | Select-Object -First 1).FullName}
$sdk=if($env:ANDROID_HOME){$env:ANDROID_HOME}else{Join-Path $homeDir 'toolchain\android-sdk'}
$bt=Join-Path $sdk 'build-tools\36.0.0'
$platform=Join-Path $sdk 'platforms\android-36\android.jar'
$java=Join-Path $jdk 'bin\java.exe'
$aapt=Join-Path $bt 'aapt2.exe'
$signer=Join-Path $bt 'lib\apksigner.jar'
$signDir=Join-Path $homeDir 'signing'
$keystore=Join-Path $signDir 'cloudnotes-release.p12'
$protected=Join-Path $signDir 'cloudnotes-release.dpapi'
$alias='cloudnotes'
function Invoke-AndroidTool([string]$tool,[string[]]$paramsList){
    & $tool @paramsList
    if ($LASTEXITCODE -ne 0){throw "Build failed in $tool ($LASTEXITCODE)"}
}
if(!(Test-Path -LiteralPath $platform) -or !(Test-Path -LiteralPath $java)){throw 'Set JAVA_HOME to JDK 17 and ANDROID_HOME to an SDK containing API 36 and build-tools 36.0.0'}
if(!(Test-Path -LiteralPath (Join-Path $project 'dist\sw.js'))){throw 'Run npm run build first'}
$build=Join-Path $project ('.verify\android-'+[Guid]::NewGuid().ToString('N').Substring(0,10))
New-Item -ItemType Directory -Path $build -Force|Out-Null
Push-Location -LiteralPath $build
try{
    foreach($d in @('classes','dex','assets','generated')){New-Item -ItemType Directory -Path $d | Out-Null}
    Copy-Item -LiteralPath (Join-Path $project 'dist') -Destination 'assets\web' -Recurse
    $source=Join-Path $project 'android'
    Invoke-AndroidTool 'node.exe' @((Join-Path $PSScriptRoot 'android-icons.mjs'))
    Invoke-AndroidTool $aapt @('compile','--dir',(Join-Path $source 'res'),'-o','resources.zip')
    Invoke-AndroidTool $aapt @('link','-o','base.apk','--manifest',(Join-Path $source 'AndroidManifest.xml'),'-I',$platform,'--java','generated','--min-sdk-version','26','--target-sdk-version','36','resources.zip')
    $code=Get-ChildItem -Path (Join-Path $source 'src'),'generated' -Recurse -Filter '*.java' | ForEach-Object {$_.FullName}
    $options=@('-encoding','UTF-8','-source','8','-target','8','-bootclasspath',($platform+';'+(Join-Path $bt 'core-lambda-stubs.jar')),'-d','classes')+$code
    Invoke-AndroidTool (Join-Path $jdk 'bin\javac.exe') $options
    $jar=Join-Path $jdk 'bin\jar.exe'
    Invoke-AndroidTool $jar @('cf','classes.jar','-C','classes','.')
    Invoke-AndroidTool $java @('-Xmx512m','-cp',(Join-Path $bt 'lib\d8.jar'),'com.android.tools.r8.D8','--release','--min-api','26','--lib',$platform,'--output','dex','classes.jar')
    # jar normalizes entry separators on Windows. Android's AssetManager requires forward slashes.
    Invoke-AndroidTool $jar @('uf','base.apk','-C','dex','classes.dex','assets')
    $entries=& $jar tf base.apk
    if($entries -notcontains 'assets/web/index.html' -or ($entries | Where-Object { $_.Contains('\') })){throw 'Invalid Android asset paths'}
    $align=Join-Path $bt 'zipalign.exe'
    Invoke-AndroidTool $align @('-P','16','4','base.apk','aligned.apk')
    if($CreateSigningKey -and !(Test-Path -LiteralPath $keystore) -and !(Test-Path -LiteralPath $protected)){
        New-Item -ItemType Directory -Path $signDir -Force|Out-Null
        $random=[byte[]]::new(36)
        $generator=[Security.Cryptography.RandomNumberGenerator]::Create()
        $generator.GetBytes($random)
        $generator.Dispose()
        $env:CLOUDNOTES_SIGN_PW=[Convert]::ToBase64String($random)
        $env:CLOUDNOTES_SIGN_PW | ConvertTo-SecureString -AsPlainText -Force | ConvertFrom-SecureString | Set-Content -LiteralPath $protected -Encoding ASCII
        Invoke-AndroidTool (Join-Path $jdk 'bin\keytool.exe') @('-genkeypair','-alias',$alias,'-keyalg','RSA','-keysize','3072','-validity','12000','-dname','CN=CloudNotes Personal Release','-keystore',$keystore,'-storetype','PKCS12','-storepass:env','CLOUDNOTES_SIGN_PW','-noprompt')
    }
    if(!(Test-Path -LiteralPath $keystore) -or !(Test-Path -LiteralPath $protected)){throw 'No release key found. Use -CreateSigningKey for the initial build only.'}
    $password=Get-Content -LiteralPath $protected | ConvertTo-SecureString
    $env:CLOUDNOTES_SIGN_PW=[System.Net.NetworkCredential]::new('',$password).Password
    Invoke-AndroidTool $java @('-jar',$signer,'sign','--ks',$keystore,'--ks-key-alias',$alias,'--ks-pass','env:CLOUDNOTES_SIGN_PW','--v4-signing-enabled','false','--out','CloudNotes.apk','aligned.apk')
    Invoke-AndroidTool $java @('-jar',$signer,'verify','--verbose','--print-certs','CloudNotes.apk')
    Invoke-AndroidTool $align @('-c','-P','16','4','CloudNotes.apk')
    $destination=Join-Path $project 'downloads'
    New-Item -ItemType Directory -Path $destination -Force | Out-Null
    Copy-Item -LiteralPath 'CloudNotes.apk' -Destination (Join-Path $destination 'CloudNotes.apk') -Force
    Get-FileHash -Algorithm SHA256 -LiteralPath 'CloudNotes.apk' | Format-List Algorithm,Hash
    Write-Output "Built $destination\CloudNotes.apk"
}finally{
    $env:CLOUDNOTES_SIGN_PW=$null
    Pop-Location
}
