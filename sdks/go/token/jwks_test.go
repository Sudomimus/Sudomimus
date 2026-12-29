package token

import (
	"crypto/x509"
	"encoding/base64"
	"encoding/pem"
	"math/big"
	"strings"
	"testing"
)

func TestApplicationJSONWebKey_PublicKeyPEM(t *testing.T) {
	keys := generateRSAKeyPair(t)
	jwk := ApplicationJSONWebKey{
		KeyType:   "RSA",
		Use:       "sig",
		Algorithm: "RS256",
		KeyID:     "key-1",
		Modulus:   base64.RawURLEncoding.EncodeToString(keys.privateKey.PublicKey.N.Bytes()),
		Exponent:  base64.RawURLEncoding.EncodeToString(big.NewInt(int64(keys.privateKey.PublicKey.E)).Bytes()),
	}

	got, err := jwk.PublicKeyPEM()
	if err != nil {
		t.Fatalf("convert JWK: %v", err)
	}
	if got != keys.publicPEM {
		t.Fatalf("converted PEM does not match generated public key")
	}
	pkcs1 := pem.EncodeToMemory(&pem.Block{
		Type: "RSA PUBLIC KEY", Bytes: x509.MarshalPKCS1PublicKey(&keys.privateKey.PublicKey),
	})
	parsed, err := ParseAccessToken(mintAccessToken(t, keys.privateKey, "application"))
	if err != nil || !parsed.VerifySignature(string(pkcs1)) {
		t.Fatalf("verify with a PKCS #1 RSA public key: %v", err)
	}
}

func TestApplicationJSONWebKey_PublicKeyPEMRejectsUnsupportedKeyType(t *testing.T) {
	_, err := (ApplicationJSONWebKey{KeyType: "EC", Use: "sig", KeyID: "key-1"}).PublicKeyPEM()
	if err == nil || !strings.Contains(err.Error(), `unsupported JWK key type "EC"`) {
		t.Fatalf("expected unsupported key type error, got %v", err)
	}
}
