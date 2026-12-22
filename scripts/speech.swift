// macOS 26+. Only already installed on-device languages are eligible.
import Foundation
import Speech
import AVFoundation

struct Word: Encodable {
    let text: String
    let start: Int
    let end: Int
}
let installed = await SpeechTranscriber.installedLocales
let language = CommandLine.arguments[1]
guard let locale = installed.first(where: { $0.identifier == language }) else {
    print("[]")
    exit(2)
}
let transcriber = SpeechTranscriber(locale: locale, transcriptionOptions: [], reportingOptions: [], attributeOptions: [.audioTimeRange])
let analyzer = SpeechAnalyzer(modules: [transcriber])
let collect = Task {
    var words: [Word] = []
    for try await result in transcriber.results {
        for run in result.text.runs {
            guard let range = run.audioTimeRange else { continue }
            let text = String(result.text[run.range].characters).trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty {
                words.append(Word(text: text, start: Int(range.start.seconds * 1000), end: Int(range.end.seconds * 1000)))
            }
        }
    }
    return words
}
do {
    let file = try AVAudioFile(forReading: URL(fileURLWithPath: CommandLine.arguments[2]))
    try await analyzer.start(inputAudioFile: file, finishAfterFile: true)
    let words = try await collect.value
    FileHandle.standardOutput.write(try JSONEncoder().encode(words))
} catch {
    exit(1)
}
