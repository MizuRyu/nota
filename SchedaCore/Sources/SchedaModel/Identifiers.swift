import CryptoKit
import Foundation

public struct NoteID: Hashable, Sendable, LosslessStringConvertible {
    let uuid: UUID

    init(uuid: UUID) { self.uuid = uuid }

    public init() { uuid = UUID() }

    public init?(_ description: String) {
        guard let uuid = lowercaseUUID(description) else { return nil }
        self.uuid = uuid
    }

    public var description: String { uuid.uuidString.lowercased() }
}

public struct RevisionID: Hashable, Sendable, LosslessStringConvertible {
    let uuid: UUID

    public init() { uuid = UUID() }

    public init?(_ description: String) {
        guard let uuid = lowercaseUUID(description) else { return nil }
        self.uuid = uuid
    }

    public var description: String { uuid.uuidString.lowercased() }
}

public struct AttachmentID: Hashable, Sendable, LosslessStringConvertible {
    public let description: String

    public init(contentOf data: Data) {
        description = SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined()
    }

    public init?(_ description: String) {
        guard description.count == 64, description.allSatisfy({ "0123456789abcdef".contains($0) }) else {
            return nil
        }
        self.description = description
    }
}

public func conflictCopyID(of original: NoteID, localRevision: RevisionID) -> NoteID {
    var input = Data("scheda-conflict-1".utf8)
    input.append(contentsOf: bytes(of: original.uuid))
    input.append(contentsOf: bytes(of: localRevision.uuid))
    var digest = Array(SHA256.hash(data: input).prefix(16))
    digest[6] = (digest[6] & 0x0F) | 0x80  // RFC 9562 の版 8
    digest[8] = (digest[8] & 0x3F) | 0x80  // RFC 9562 の variant
    let uuid = digest.withUnsafeBytes { UUID(uuid: $0.loadUnaligned(as: uuid_t.self)) }
    return NoteID(uuid: uuid)
}

private func lowercaseUUID(_ string: String) -> UUID? {
    guard let uuid = UUID(uuidString: string), uuid.uuidString.lowercased() == string else { return nil }
    return uuid
}

private func bytes(of uuid: UUID) -> [UInt8] {
    withUnsafeBytes(of: uuid.uuid) { Array($0) }
}
