package token

import "encoding/base64"

// All three JWT segments use unpadded base64url on the wire.
var b64url = base64.URLEncoding.WithPadding(base64.NoPadding)
