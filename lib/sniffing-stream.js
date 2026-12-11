var Readable = require('stream').Readable

// A Readable that wraps another (paused) Readable and inspects only the first
// chunk before forwarding every byte unchanged. The source is attached lazily
// on the first real read, so merely constructing the wrapper while a
// fileFilter is still pending never starts flowing the busboy part and cannot
// drain a small file before the storage engine attaches a consumer.
//
// `sniffer(chunk)` returns an Error when the leading bytes fail verification;
// that error is emitted through this stream, which routes it into multer's
// normal file 'error' -> abort cleanup path.
function SniffingStream (source, sniffer) {
  Readable.call(this, {
    highWaterMark: source.readableHighWaterMark,
    autoDestroy: true
  })

  this._source = source
  this._sniffer = sniffer
  this._sniffed = false
  this._sourceStarted = false
  this._sourceEnded = false

  var self = this

  source.on('limit', function () { self.emit('limit') })

  // Forward source-side failures (request abort, parser error) to the stream
  // the storage engine is actually consuming. Verification errors originate on
  // this wrapper and never come back through this listener.
  source.on('error', function (err) {
    self.destroy(err)
  })
}

SniffingStream.prototype = Object.create(Readable.prototype)
SniffingStream.prototype.constructor = SniffingStream

SniffingStream.prototype._startSource = function _startSource () {
  if (this._sourceStarted) return
  this._sourceStarted = true

  var self = this
  var source = this._source

  // Paused-mode pull: 'readable' announces data, and read() fetches one chunk
  // at a time on demand. No 'data' listener is attached, so the source never
  // enters flowing mode on its own.
  source.on('readable', function () {
    self._pull()
  })

  source.on('end', function () {
    self._sourceEnded = true

    // An empty part never produced a chunk, so the sniffer has not had a
    // chance to run. Give it an empty buffer so an unverifiable part is still
    // rejected rather than silently accepted.
    if (!self._sniffed) {
      var err = self._sniffer(Buffer.alloc(0))
      if (err) return self.destroy(err)
    }

    self.push(null)
  })

  source.on('error', function (err) {
    self.destroy(err)
  })
}

SniffingStream.prototype._pull = function _pull () {
  while (true) {
    var chunk = this._source.read()
    if (chunk === null) break

    if (!this._sniffed) {
      this._sniffed = true
      var err = this._sniffer(chunk)
      if (err) return this.destroy(err)
    }

    if (!this.push(chunk)) break
  }
}

SniffingStream.prototype._read = function _read () {
  if (!this._sourceStarted) {
    this._startSource()
    // Starting may have already buffered data behind a 'readable' event that
    // fired before the listener was attached, so pull once explicitly.
  }

  if (this._sourceEnded) {
    this.push(null)
    return
  }

  this._pull()
}

// Tearing the wrapper down must release the busboy source too, otherwise the
// part keeps its listeners (and, when still open, its file descriptor) after
// the request has already failed.
SniffingStream.prototype._destroy = function _destroy (err, callback) {
  var source = this._source

  source.removeAllListeners('readable')
  source.removeAllListeners('end')

  if (!source.destroyed) source.destroy(err)

  callback(err)
}

module.exports = SniffingStream
