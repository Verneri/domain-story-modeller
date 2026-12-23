import Foundation
import Darwin

// Stage on the destination volume so an update is a single directory swap.
func install(_ source: URL, in directory: URL) throws {
    let files = FileManager.default
    let destination = directory.appendingPathComponent(source.lastPathComponent)
    let id = "io.github.verneri.domain-story-modeller"
    let existing = files.fileExists(atPath: destination.path)
    guard Bundle(url: source)?.bundleIdentifier == id,
          (try? files.destinationOfSymbolicLink(atPath: destination.path)) == nil,
          !existing || Bundle(url: destination)?.bundleIdentifier == id else {
        throw NSError(domain: "DSM", code: 1, userInfo: [
            NSLocalizedDescriptionKey: "Unexpected application or symbolic link at \(destination.path)"
        ])
    }
    let staging = directory.appendingPathComponent(".dsm-" + UUID().uuidString)
    try files.createDirectory(at: staging, withIntermediateDirectories: false)
    let staged = staging.appendingPathComponent(source.lastPathComponent)
    var keepBackup = false
    defer { if !keepBackup { try? files.removeItem(at: staging) } }
    try files.copyItem(at: source, to: staged)
    let verify = Process()
    verify.executableURL = URL(fileURLWithPath: "/usr/bin/codesign")
    verify.arguments = ["--verify", "--deep", "--strict", staged.path]
    try verify.run()
    verify.waitUntilExit()
    guard verify.terminationStatus == 0 else {
        throw NSError(domain: "DSM", code: 2, userInfo: [NSLocalizedDescriptionKey: "Invalid staged signature"])
    }
    if existing {
        guard renamex_np(staged.path, destination.path, UInt32(RENAME_SWAP)) == 0 else {
            throw NSError(domain: NSPOSIXErrorDomain, code: Int(errno))
        }
        do {
            try files.trashItem(at: staged, resultingItemURL: nil)
        } catch {
            keepBackup = true
            print("Previous version retained at \(staged.path)")
        }
    } else {
        try files.moveItem(at: staged, to: destination)
    }
}

do {
    try install(URL(fileURLWithPath: CommandLine.arguments[1]), in: URL(fileURLWithPath: CommandLine.arguments[2]))
} catch {
    fputs("Installation failed: \(error.localizedDescription)\n", stderr)
    exit(1)
}
