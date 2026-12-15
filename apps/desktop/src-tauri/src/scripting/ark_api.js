// ark API — injected before user scripts
// __ctx_json is a global string set by the Rust host
var __ctx = JSON.parse(__ctx_json);
var __phase = __phase_str; // "pre_request" or "post_response"

var __mutations = {
  env: {},
  globals: {},
  variables: {},
  tests: [],
  console: [],
  request: {
    method: __ctx.request.method,
    url: __ctx.request.url,
    headers: Object.assign({}, __ctx.request.headers),
    body: __ctx.request.body
  }
};

// Helper: deep clone a simple value
function __clone(v) {
  if (v === null || v === undefined) return v;
  if (typeof v === "object") return JSON.parse(JSON.stringify(v));
  return v;
}

// --- console ---
var console = {
  log: function() {
    var args = Array.prototype.slice.call(arguments);
    __mutations.console.push({ level: "log", message: args.map(String).join(" ") });
  },
  warn: function() {
    var args = Array.prototype.slice.call(arguments);
    __mutations.console.push({ level: "warn", message: args.map(String).join(" ") });
  },
  error: function() {
    var args = Array.prototype.slice.call(arguments);
    __mutations.console.push({ level: "error", message: args.map(String).join(" ") });
  },
  info: function() {
    var args = Array.prototype.slice.call(arguments);
    __mutations.console.push({ level: "info", message: args.map(String).join(" ") });
  }
};

// --- env/globals/variables stores ---
function __makeStore(source, target) {
  var data = Object.assign({}, source);
  return {
    get: function(k) { return data[k]; },
    set: function(k, v) { data[k] = String(v); target[k] = String(v); },
    unset: function(k) { delete data[k]; target[k] = null; },
    has: function(k) { return Object.prototype.hasOwnProperty.call(data, k); },
    toObject: function() { return Object.assign({}, data); }
  };
}

// --- Encoding, Buffer, CryptoJS, require, and HTTP helpers ---
var __B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

function __utf8Encode(str) {
  var s = String(str);
  var out = [];
  for (var i = 0; i < s.length; i++) {
    var c = s.charCodeAt(i);
    if (c < 0x80) {
      out.push(c);
    } else if (c < 0x800) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) {
      var c2 = s.charCodeAt(++i);
      var cp = 0x10000 + (((c & 0x3ff) << 10) | (c2 & 0x3ff));
      out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return new Uint8Array(out);
}

function __utf8Decode(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; ) {
    var b1 = bytes[i++];
    if (b1 < 0x80) {
      out += String.fromCharCode(b1);
    } else if ((b1 & 0xe0) === 0xc0 && i < bytes.length) {
      var b2 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x1f) << 6) | (b2 & 0x3f));
    } else if ((b1 & 0xf0) === 0xe0 && i + 1 < bytes.length) {
      var b2 = bytes[i++], b3 = bytes[i++];
      out += String.fromCharCode(((b1 & 0x0f) << 12) | ((b2 & 0x3f) << 6) | (b3 & 0x3f));
    } else if ((b1 & 0xf8) === 0xf0 && i + 2 < bytes.length) {
      var b2 = bytes[i++], b3 = bytes[i++], b4 = bytes[i++];
      var cp = ((b1 & 0x07) << 18) | ((b2 & 0x3f) << 12) | ((b3 & 0x3f) << 6) | (b4 & 0x3f);
      cp -= 0x10000;
      out += String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff));
    }
  }
  return out;
}

function __bytesToBase64(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i += 3) {
    var a = bytes[i];
    var b = i + 1 < bytes.length ? bytes[i + 1] : 0;
    var c = i + 2 < bytes.length ? bytes[i + 2] : 0;
    var trip = (a << 16) | (b << 8) | c;
    out += __B64_CHARS[(trip >> 18) & 63];
    out += __B64_CHARS[(trip >> 12) & 63];
    out += i + 1 < bytes.length ? __B64_CHARS[(trip >> 6) & 63] : "=";
    out += i + 2 < bytes.length ? __B64_CHARS[trip & 63] : "=";
  }
  return out;
}

function __base64ToBytes(b64) {
  var clean = String(b64).replace(/[^A-Za-z0-9+/=]/g, "");
  var out = [];
  for (var i = 0; i < clean.length; i += 4) {
    var c1 = __B64_CHARS.indexOf(clean[i]);
    var c2 = __B64_CHARS.indexOf(clean[i + 1]);
    var c3 = clean[i + 2] === "=" ? -1 : __B64_CHARS.indexOf(clean[i + 2]);
    var c4 = clean[i + 3] === "=" ? -1 : __B64_CHARS.indexOf(clean[i + 3]);
    if (c1 < 0 || c2 < 0) break;
    out.push((c1 << 2) | (c2 >> 4));
    if (c3 >= 0) out.push(((c2 & 15) << 4) | (c3 >> 2));
    if (c4 >= 0) out.push(((c3 & 3) << 6) | c4);
  }
  return new Uint8Array(out);
}

function __bytesToHex(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) {
    var h = bytes[i].toString(16);
    out += h.length === 1 ? "0" + h : h;
  }
  return out;
}

function __hexToBytes(hex) {
  var clean = String(hex).replace(/\s+/g, "");
  var out = new Uint8Array(Math.floor(clean.length / 2));
  for (var i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.substr(i * 2, 2), 16) || 0;
  }
  return out;
}

function __latin1ToBytes(str) {
  var s = String(str);
  var out = new Uint8Array(s.length);
  for (var i = 0; i < s.length; i++) out[i] = s.charCodeAt(i) & 0xff;
  return out;
}

function __bytesToLatin1(bytes) {
  var out = "";
  for (var i = 0; i < bytes.length; i++) out += String.fromCharCode(bytes[i]);
  return out;
}

(function(g) {
class Buffer extends Uint8Array {
  static from(value, encoding) {
    if (typeof value === "string") {
      var enc = (encoding || "utf8").toLowerCase();
      if (enc === "base64") return new Buffer(__base64ToBytes(value));
      if (enc === "hex") return new Buffer(__hexToBytes(value));
      if (enc === "latin1" || enc === "binary" || enc === "ascii") return new Buffer(__latin1ToBytes(value));
      return new Buffer(__utf8Encode(value));
    }
    if (value instanceof ArrayBuffer) return new Buffer(new Uint8Array(value));
    if (ArrayBuffer.isView(value)) return new Buffer(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    if (Array.isArray(value)) return new Buffer(value);
    throw new TypeError("Unsupported Buffer.from input");
  }
  static alloc(size, fill) {
    var buf = new Buffer(size);
    if (fill !== undefined) {
      if (typeof fill === "number") buf.fill(fill);
      else if (typeof fill === "string" && fill.length > 0) {
        var f = Buffer.from(fill);
        for (var i = 0; i < size; i++) buf[i] = f[i % f.length];
      }
    }
    return buf;
  }
  static concat(list, totalLength) {
    var len = totalLength !== undefined ? totalLength : list.reduce(function(acc, b) { return acc + b.length; }, 0);
    var out = new Buffer(len);
    var offset = 0;
    for (var i = 0; i < list.length && offset < len; i++) {
      var chunk = list[i];
      var copyLen = Math.min(chunk.length, len - offset);
      out.set(chunk.subarray(0, copyLen), offset);
      offset += copyLen;
    }
    return out;
  }
  static isBuffer(b) { return b instanceof Buffer; }
  toString(encoding) {
    var enc = (encoding || "utf8").toLowerCase();
    if (enc === "base64") return __bytesToBase64(this);
    if (enc === "hex") return __bytesToHex(this);
    if (enc === "latin1" || enc === "binary" || enc === "ascii") return __bytesToLatin1(this);
    return __utf8Decode(this);
  }
}

function btoa(str) { return __bytesToBase64(__latin1ToBytes(str)); }
function atob(b64) { return __bytesToLatin1(__base64ToBytes(b64)); }

function __WordArray(bytes) {
  var b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || 0);
  var words = [];
  for (var i = 0; i < b.length; i += 4) {
    words.push(((b[i] || 0) << 24) | ((b[i + 1] || 0) << 16) | ((b[i + 2] || 0) << 8) | (b[i + 3] || 0));
  }
  return {
    words: words,
    sigBytes: b.length,
    __bytes: b,
    toString: function(encoder) {
      return encoder && typeof encoder.stringify === "function"
        ? encoder.stringify(this)
        : __bytesToHex(b);
    }
  };
}

function __toRawBytes(val) {
  if (val && val.__bytes instanceof Uint8Array) return val.__bytes;
  if (val instanceof Uint8Array) return val;
  return __utf8Encode(val === undefined || val === null ? "" : String(val));
}

var CryptoJS = {
  enc: {
    Hex: {
      parse: function(hex) { return __WordArray(__hexToBytes(hex)); },
      stringify: function(wa) { return __bytesToHex(__toRawBytes(wa)); }
    },
    Base64: {
      parse: function(b64) { return __WordArray(__base64ToBytes(b64)); },
      stringify: function(wa) { return __bytesToBase64(__toRawBytes(wa)); }
    },
    Utf8: {
      parse: function(str) { return __WordArray(__utf8Encode(str)); },
      stringify: function(wa) { return __utf8Decode(__toRawBytes(wa)); }
    },
    Latin1: {
      parse: function(str) { return __WordArray(__latin1ToBytes(str)); },
      stringify: function(wa) { return __bytesToLatin1(__toRawBytes(wa)); }
    }
  },
  SHA256: function(msg) {
    return __WordArray(__base64ToBytes(__host_digest("sha256", __bytesToBase64(__toRawBytes(msg)))));
  },
  SHA512: function(msg) {
    return __WordArray(__base64ToBytes(__host_digest("sha512", __bytesToBase64(__toRawBytes(msg)))));
  },
  MD5: function(msg) {
    return __WordArray(__base64ToBytes(__host_digest("md5", __bytesToBase64(__toRawBytes(msg)))));
  },
  HmacSHA256: function(msg, key) {
    return __WordArray(__base64ToBytes(__host_hmac("sha256", __bytesToBase64(__toRawBytes(key)), __bytesToBase64(__toRawBytes(msg)))));
  },
  HmacSHA512: function(msg, key) {
    return __WordArray(__base64ToBytes(__host_hmac("sha512", __bytesToBase64(__toRawBytes(key)), __bytesToBase64(__toRawBytes(msg)))));
  },
  HmacMD5: function(msg, key) {
    return __WordArray(__base64ToBytes(__host_hmac("md5", __bytesToBase64(__toRawBytes(key)), __bytesToBase64(__toRawBytes(msg)))));
  }
};

function require(mod) {
  if (mod === "buffer") return { Buffer: Buffer };
  if (mod === "uuid") return { v4: function() { return __host_uuid_v4(); } };
  if (mod === "crypto-js") return CryptoJS;
  throw new Error("Module '" + mod + "' is not supported in ApiArk script sandbox");
}

g.Buffer = Buffer;
g.btoa = btoa;
g.atob = atob;
g.CryptoJS = CryptoJS;
g.require = require;
})(globalThis);

// --- expect (lightweight Chai-like) ---
function __expect(val) {
  var negate = false;

  function check(pass, msg) {
    if (negate) pass = !pass;
    if (!pass) throw new Error(msg);
  }

  var api = {
    to: null,
    not: null,
    equal: function(exp) {
      check(val === exp, "expected " + JSON.stringify(val) + " to " + (negate ? "not " : "") + "equal " + JSON.stringify(exp));
      return api;
    },
    eql: function(exp) {
      check(JSON.stringify(val) === JSON.stringify(exp), "expected deep equal");
      return api;
    },
    a: function(t) {
      var actual = typeof val;
      if (t === "array") {
        check(Array.isArray(val), "expected " + JSON.stringify(val) + " to be an array");
      } else if (t === "null") {
        check(val === null, "expected null");
      } else {
        check(actual === t, "expected type " + t + " but got " + actual);
      }
      return api;
    },
    include: function(item) {
      if (typeof val === "string") {
        check(val.indexOf(item) !== -1, "expected string to include " + JSON.stringify(item));
      } else if (Array.isArray(val)) {
        check(val.indexOf(item) !== -1, "expected array to include " + JSON.stringify(item));
      } else if (typeof val === "object" && val !== null) {
        check(item in val, "expected object to have key " + JSON.stringify(item));
      } else {
        check(false, "include not supported for " + typeof val);
      }
      return api;
    },
    property: function(prop) {
      check(val != null && typeof val === "object" && prop in val,
        "expected object to have property " + JSON.stringify(prop));
      return api;
    },
    above: function(n) { check(val > n, "expected " + val + " to be above " + n); return api; },
    below: function(n) { check(val < n, "expected " + val + " to be below " + n); return api; },
    least: function(n) { check(val >= n, "expected " + val + " to be at least " + n); return api; },
    most: function(n) { check(val <= n, "expected " + val + " to be at most " + n); return api; },
    lengthOf: function(n) {
      var len = val && val.length;
      check(len === n, "expected length " + n + " but got " + len);
      return api;
    },
    match: function(re) {
      var regex = (typeof re === "string") ? new RegExp(re) : re;
      check(regex.test(val), "expected " + JSON.stringify(val) + " to match " + re);
      return api;
    },
    oneOf: function(list) {
      check(list.indexOf(val) !== -1, "expected " + JSON.stringify(val) + " to be one of " + JSON.stringify(list));
      return api;
    },
    exist: null
  };

  // Boolean-style assertions accessed as getters via to.be.*
  var be = {
    a: api.a,
    an: api.a,
    above: api.above,
    below: api.below
  };

  // Define getter properties on be
  Object.defineProperty(be, "true", { get: function() { check(val === true, "expected true"); return api; } });
  Object.defineProperty(be, "false", { get: function() { check(val === false, "expected false"); return api; } });
  Object.defineProperty(be, "null", { get: function() { check(val === null, "expected null"); return api; } });
  Object.defineProperty(be, "undefined", { get: function() { check(val === undefined, "expected undefined"); return api; } });
  Object.defineProperty(be, "ok", { get: function() { check(!!val, "expected truthy value"); return api; } });
  Object.defineProperty(be, "empty", { get: function() {
    if (typeof val === "string" || Array.isArray(val)) check(val.length === 0, "expected empty");
    else if (typeof val === "object" && val !== null) check(Object.keys(val).length === 0, "expected empty object");
    else check(false, "empty not supported for " + typeof val);
    return api;
  }});

  var have = {
    property: api.property,
    lengthOf: api.lengthOf
  };

  var to = {
    equal: api.equal,
    eql: api.eql,
    deep: { equal: api.eql },
    be: be,
    have: have,
    include: api.include,
    match: api.match,
    a: api.a,
    an: api.a,
    oneOf: api.oneOf,
    not: null
  };

  // to.not flips negate
  Object.defineProperty(to, "not", { get: function() { negate = !negate; return to; } });
  Object.defineProperty(api, "to", { get: function() { return to; } });
  Object.defineProperty(api, "not", { get: function() { negate = !negate; return api; } });

  // exist as getter on api
  Object.defineProperty(api, "exist", { get: function() {
    check(val !== null && val !== undefined, "expected value to exist");
    return api;
  }});

  return api;
}

// --- ark object ---
var ark = {
  request: {
    get url() { return __mutations.request.url; },
    get method() { return __mutations.request.method; },
    get headers() { return Object.assign({}, __mutations.request.headers); },
    get body() { return __mutations.request.body; },
    setUrl: function(u) {
      if (__phase !== "pre_request") throw new Error("Cannot modify request in post-response phase");
      __mutations.request.url = String(u);
    },
    setMethod: function(m) {
      if (__phase !== "pre_request") throw new Error("Cannot modify request in post-response phase");
      __mutations.request.method = String(m).toUpperCase();
    },
    setHeader: function(k, v) {
      if (__phase !== "pre_request") throw new Error("Cannot modify request in post-response phase");
      __mutations.request.headers[k] = String(v);
    },
    removeHeader: function(k) {
      if (__phase !== "pre_request") throw new Error("Cannot modify request in post-response phase");
      delete __mutations.request.headers[k];
    },
    setBody: function(b) {
      if (__phase !== "pre_request") throw new Error("Cannot modify request in post-response phase");
      __mutations.request.body = (b === null || b === undefined) ? null : String(b);
    }
  },
  response: __ctx.response ? {
    get status() { return __ctx.response.status; },
    get statusText() { return __ctx.response.statusText; },
    get headers() { return Object.assign({}, __ctx.response.headers); },
    get body() { return __ctx.response.body; },
    get time() { return __ctx.response.timeMs; },
    get size() { return __ctx.response.sizeBytes; },
    json: function() { return JSON.parse(__ctx.response.body); },
    text: function() { return __ctx.response.body; }
  } : null,
  env: __makeStore(__ctx.env, __mutations.env),
  globals: __makeStore(__ctx.globals, __mutations.globals),
  variables: __makeStore(__ctx.variables, __mutations.variables),
  test: function(name, fn) {
    try {
      fn();
      __mutations.tests.push({ name: name, passed: true, error: null });
    } catch(e) {
      __mutations.tests.push({ name: name, passed: false, error: e.message || String(e) });
    }
  },
  expect: __expect,
  sendRequest: function(req, cb) { return __sendRequest(req, cb); }
};

function __replaceIn(template) {
  return String(template).replace(/\{\{([^}]+)\}\}/g, function(full, rawKey) {
    var key = rawKey.trim();
    if (key === "$guid") return __host_uuid_v4();
    if (key === "$timestamp") return String(Math.floor(Date.now() / 1000));
    if (key === "$isoTimestamp") return new Date().toISOString();
    if (key === "$randomInt") return String(Math.floor(Math.random() * 1001));
    if (ark.variables.has(key)) return String(ark.variables.get(key));
    if (ark.env.has(key)) return String(ark.env.get(key));
    if (ark.globals.has(key)) return String(ark.globals.get(key));
    return full;
  });
}

function __sendRequest(req, cb) {
  var payload = { method: "GET", url: "", headers: {}, body: null };
  if (typeof req === "string") {
    payload.url = req;
  } else if (req && typeof req === "object") {
    payload.url = typeof req.url === "string" ? req.url : (req.url && req.url.raw ? req.url.raw : String(req.url || ""));
    payload.method = (req.method || "GET").toUpperCase();
    var hdrs = req.header || req.headers;
    if (Array.isArray(hdrs)) {
      for (var i = 0; i < hdrs.length; i++) {
        if (hdrs[i] && hdrs[i].key && !hdrs[i].disabled) payload.headers[hdrs[i].key] = String(hdrs[i].value || "");
      }
    } else if (hdrs && typeof hdrs === "object") {
      Object.keys(hdrs).forEach(function(k) { payload.headers[k] = String(hdrs[k]); });
    }
    if (typeof req.body === "string") {
      payload.body = req.body;
    } else if (req.body && typeof req.body === "object") {
      if (req.body.mode === "raw" && req.body.raw !== undefined) {
        payload.body = String(req.body.raw);
      } else if (req.body.mode === "urlencoded" && Array.isArray(req.body.urlencoded)) {
        var pairs = [];
        for (var j = 0; j < req.body.urlencoded.length; j++) {
          var item = req.body.urlencoded[j];
          if (item && item.key && !item.disabled) {
            pairs.push(encodeURIComponent(item.key) + "=" + encodeURIComponent(item.value || ""));
          }
        }
        payload.body = pairs.join("&");
        if (!payload.headers["Content-Type"] && !payload.headers["content-type"]) {
          payload.headers["Content-Type"] = "application/x-www-form-urlencoded";
        }
      } else if (req.body.content !== undefined) {
        payload.body = String(req.body.content);
      }
    }
  }

  var raw = JSON.parse(__host_send_request(JSON.stringify(payload)));
  if (raw.error) {
    var err = new Error(raw.error);
    if (typeof cb === "function") cb(err, null);
    return null;
  }
  var resp = {
    code: raw.status,
    status: raw.status,
    statusText: raw.statusText || "",
    headers: raw.headers || {},
    body: raw.body || "",
    responseTime: raw.timeMs || 0,
    reason: function() { return raw.statusText || ""; },
    text: function() { return raw.body || ""; },
    json: function() { return JSON.parse(raw.body || "null"); }
  };
  if (typeof cb === "function") cb(null, resp);
  return resp;
}

// --- Postman (pm.*) compatibility shim ---
var pm = {
  environment: {
    get: ark.env.get,
    set: ark.env.set,
    unset: ark.env.unset,
    has: ark.env.has,
    toObject: ark.env.toObject,
    replaceIn: __replaceIn
  },
  globals: {
    get: ark.globals.get,
    set: ark.globals.set,
    unset: ark.globals.unset,
    has: ark.globals.has,
    toObject: ark.globals.toObject
  },
  collectionVariables: {
    get: ark.variables.get,
    set: ark.variables.set,
    unset: ark.variables.unset,
    has: ark.variables.has,
    toObject: ark.variables.toObject
  },
  variables: {
    get: function(k) {
      if (ark.variables.has(k)) return ark.variables.get(k);
      if (ark.env.has(k)) return ark.env.get(k);
      if (ark.globals.has(k)) return ark.globals.get(k);
      return undefined;
    },
    set: ark.variables.set,
    unset: ark.variables.unset,
    has: function(k) { return ark.variables.has(k) || ark.env.has(k) || ark.globals.has(k); },
    replaceIn: __replaceIn
  },
  request: {
    get method() { return __mutations.request.method; },
    get url() { return __mutations.request.url; },
    headers: {
      get: function(k) {
        var lk = String(k).toLowerCase();
        var keys = Object.keys(__mutations.request.headers);
        for (var i = 0; i < keys.length; i++) {
          if (keys[i].toLowerCase() === lk) return __mutations.request.headers[keys[i]];
        }
        return undefined;
      },
      add: function(h) { if (h && h.key) ark.request.setHeader(h.key, h.value || ""); },
      upsert: function(h) { if (h && h.key) ark.request.setHeader(h.key, h.value || ""); },
      remove: function(k) { ark.request.removeHeader(k); },
      each: function(fn) {
        Object.keys(__mutations.request.headers).forEach(function(k) {
          fn({ key: k, value: __mutations.request.headers[k], disabled: false });
        });
      }
    },
    body: {
      get raw() { return __mutations.request.body || ""; },
      get mode() {
        var ct = pm.request.headers.get("Content-Type") || "";
        return ct.indexOf("x-www-form-urlencoded") !== -1 ? "urlencoded" : "raw";
      },
      urlencoded: {
        each: function(fn) {
          var raw = __mutations.request.body || "";
          if (!raw) return;
          var parts = raw.split("&");
          for (var i = 0; i < parts.length; i++) {
            if (!parts[i]) continue;
            var eq = parts[i].indexOf("=");
            var k = eq >= 0 ? parts[i].slice(0, eq) : parts[i];
            var v = eq >= 0 ? parts[i].slice(eq + 1) : "";
            fn({
              key: decodeURIComponent(k.replace(/\+/g, " ")),
              value: decodeURIComponent(v.replace(/\+/g, " ")),
              disabled: false
            });
          }
        }
      },
      toString: function() { return __mutations.request.body || ""; }
    }
  },
  response: ark.response ? {
    get code() { return ark.response.status; },
    get status() { return ark.response.status; },
    get statusText() { return ark.response.statusText; },
    get headers() { return ark.response.headers; },
    get responseTime() { return ark.response.time; },
    reason: function() { return ark.response.statusText; },
    json: ark.response.json,
    text: ark.response.text,
    to: {
      have: {
        status: function(expected) { __expect(ark.response.status).to.equal(expected); }
      }
    }
  } : null,
  test: ark.test,
  expect: ark.expect,
  sendRequest: __sendRequest
};

// --- Expose result for Rust to extract ---
// __result_json will be read after script execution
