import { extname } from "node:path";

// This bounds native dispatch; it does not validate file contents or sandbox viewers.
const ALLOWED_EXTENSIONS = new Set([
  ".txt",
  ".md",
  ".csv",
  ".pdf",
  ".docx",
  ".xlsx",
  ".pptx",
  ".png",
  ".jpg",
  ".jpeg",
  ".gif",
  ".webp",
  ".bmp",
  ".tif",
  ".tiff",
  ".heic",
  ".mp3",
  ".wav",
  ".m4a",
  ".ogg",
  ".flac",
  ".mp4",
  ".mov",
  ".webm",
]);

// Known runnable formats stay reveal-only, even for an opted-out workspace.
// OS associations are extensible, so an unrecognized extension still needs confirmation.
const NEVER_OPEN = new Set(
  `exe com bat cmd msi msp mst msu msix msixbundle appx appxbundle appinstaller application appref-ms
  vxd shell desklink crd xap slk iqy oqy wiz wll xlt xlshtml
  scr pif cpl dll sys drv ocx acm ax inf ins isp reg sct scf chm hlp hta htafile htc lnk url website
  library-ms search-ms searchconnector-ms settingcontent-ms diagcab wsb theme themepack deskthemepack
  gadget msc adp ade accdb accde accdr accda mdb mde mda mdw mdz wsh wsf wsc vbs vbe js jse mjs cjs
  ps1 ps1xml ps2 psc1 psc2 psd1 psm1 cdxml shb shs rdp rds printerexport cab vhd vhdx vmdk iso img
  app dmg pkg mpkg installer command workflow action scpt scptd applescript terminal tool osax prefpane
  webloc inetloc fileloc urlalias alias bookmark shortcut shortcuts mobileconfig profile bundle plugin kext
  desktop service run bin elf appimage deb rpm flatpak flatpakref snap so dylib out sh bash zsh fish dash csh
  tcsh ksh bsh awk sed pl pm rb php py pyc pyo pyw pyz pyzw pywz tcl lua vba ahk au3 jar jnlp jmod class
  apk aab ipa html htm xhtml xht shtml mht mhtml svg svgz swf doc dot xls xla xlm xlw xll ppt pot pps ppa
  docm dotm xlsm xlsb xlam xltm pptm ppam ppsm potm sldm vsdm vssm vstm xpi crx vsix`.split(
    /\s+/,
  ),
);

function extension(filename: string) {
  if (filename.trim() !== filename || /[\p{Cc}\p{Cf}/\\:]/u.test(filename))
    return;
  const suffix = extname(filename);
  if (!/^\.[a-zA-Z0-9][a-zA-Z0-9_-]{0,30}$/.test(suffix)) return;
  return suffix.toLowerCase();
}

export function attachmentOpenPolicy(
  input: {
    displayFilename: string;
    managedFilename: string;
    mode: number;
    platform: NodeJS.Platform;
  },
  isRestricted: () => boolean = () => true,
): "available" | "blocked" | "restricted" | "confirm" {
  if (input.platform !== "win32" && (input.mode & 0o111) !== 0)
    return "blocked";
  const suffix = extension(input.displayFilename);
  if (
    !suffix ||
    suffix !== extension(input.managedFilename) ||
    NEVER_OPEN.has(suffix.slice(1))
  )
    return "blocked";
  if (ALLOWED_EXTENSIONS.has(suffix)) return "available";
  return isRestricted() ? "restricted" : "confirm";
}
