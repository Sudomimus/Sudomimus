package token

import (
	"crypto/rsa"
	"crypto/x509"
	"encoding/base64"
	"encoding/json"
	"encoding/pem"
	"errors"
	"fmt"
	"math/big"
)

// ApplicationJSONWebKey is a signing public key returned by the Session JWKS endpoint.
type ApplicationJSONWebKey struct {
	KeyType   string `json:"kty"`
	Use       string `json:"use"`
	Algorithm string `json:"alg"`
	KeyID     string `json:"kid"`
	Modulus   string `json:"n,omitempty"`
	Exponent  string `json:"e,omitempty"`
	PublicKey string `json:"pub,omitempty"`
}

// UnmarshalJSON accepts the exact public fields for the selected JWK type.
func (jwk *ApplicationJSONWebKey) UnmarshalJSON(data []byte) error {
	var fields map[string]string
	if err := json.Unmarshal(data, &fields); err != nil {
		return err
	}
	key := ApplicationJSONWebKey{
		KeyType: fields["kty"], Use: fields["use"], Algorithm: fields["alg"], KeyID: fields["kid"],
		Modulus: fields["n"], Exponent: fields["e"], PublicKey: fields["pub"],
	}
	// Each variant requires every public field. A foreign or private member
	// either displaces a required field or exceeds the variant's field count.
	if (key.KeyType == "RSA" && len(fields) != 6) || (key.KeyType == "AKP" && len(fields) != 5) {
		return errors.New("sudomimus token: unexpected public JWK fields")
	}
	if _, err := key.publicKeyDER(); err != nil {
		return err
	}
	*jwk = key
	return nil
}

// ApplicationJWKS is the response returned by the Session JWKS endpoint.
type ApplicationJWKS struct {
	Keys []ApplicationJSONWebKey `json:"keys"`
}

// UnmarshalJSON validates the complete key set before replacing its contents.
func (set *ApplicationJWKS) UnmarshalJSON(data []byte) error {
	var object map[string]json.RawMessage
	if err := json.Unmarshal(data, &object); err != nil {
		return err
	}
	if len(object) != 1 || object["keys"] == nil {
		return errors.New("sudomimus token: expected a JWKS object containing keys")
	}
	var keys []json.RawMessage
	if err := json.Unmarshal(object["keys"], &keys); err != nil {
		return err
	}
	if keys == nil || len(keys) > 32 {
		return errors.New("sudomimus token: expected at most 32 JWKS keys")
	}
	decoded := ApplicationJWKS{Keys: make([]ApplicationJSONWebKey, len(keys))}
	for i, raw := range keys {
		if err := json.Unmarshal(raw, &decoded.Keys[i]); err != nil {
			return err
		}
	}
	if _, err := decoded.keysByID(); err != nil {
		return err
	}
	*set = decoded
	return nil
}

func (set ApplicationJWKS) keysByID() (map[string]*ApplicationJSONWebKey, error) {
	if set.Keys == nil || len(set.Keys) > 32 {
		return nil, errors.New("sudomimus token: expected at most 32 JWKS keys")
	}
	byID := make(map[string]*ApplicationJSONWebKey, len(set.Keys))
	for i := range set.Keys {
		key := &set.Keys[i]
		if key.KeyID == "" || byID[key.KeyID] != nil {
			return nil, errors.New("sudomimus token: JWKS key IDs must be nonempty and unique")
		}
		byID[key.KeyID] = key
	}
	return byID, nil
}

// PublicKeyPEM selects exactly one signing key from a trusted application's JWKS.
func (set ApplicationJWKS) PublicKeyPEM(keyID string) (string, error) {
	byID, err := set.keysByID()
	if err != nil {
		return "", err
	}
	key := byID[keyID]
	if key == nil {
		return "", newError(ErrUnknownKeyID, "no application signing key with kid %q", keyID)
	}
	return key.PublicKeyPEM()
}

// PublicKeyPEM converts a Session JWK into the PKIX PEM used by the verifier.
func (jwk ApplicationJSONWebKey) PublicKeyPEM() (string, error) {
	der, err := jwk.publicKeyDER()
	if err != nil {
		return "", err
	}
	return string(pem.EncodeToMemory(&pem.Block{Type: "PUBLIC KEY", Bytes: der})), nil
}

func (jwk ApplicationJSONWebKey) publicKeyDER() ([]byte, error) {
	if jwk.Use != "sig" || jwk.KeyID == "" {
		return nil, errors.New("sudomimus token: expected a signing JWK with a key ID")
	}
	switch jwk.KeyType {
	case "RSA":
		if jwk.Algorithm != rs256 || jwk.PublicKey != "" {
			return nil, errors.New("sudomimus token: expected an RS256 RSA key")
		}
		n, err := decodeKeyField(jwk.Modulus)
		if err != nil || n[0] == 0 {
			return nil, errors.New("sudomimus token: invalid RSA modulus")
		}
		e, err := decodeKeyField(jwk.Exponent)
		if err != nil || e[0] == 0 || len(e) > 4 {
			return nil, errors.New("sudomimus token: invalid RSA exponent")
		}
		exponent := new(big.Int).SetBytes(e)
		if exponent.BitLen() > 31 {
			return nil, errors.New("sudomimus token: unsupported RSA exponent")
		}
		key := &rsa.PublicKey{N: new(big.Int).SetBytes(n), E: int(exponent.Int64())}
		if !validApplicationRSAKey(key) {
			return nil, errors.New("sudomimus token: invalid RSA public key")
		}
		return x509.MarshalPKIXPublicKey(key)
	case "AKP":
		if jwk.Algorithm != mlDSA44 || jwk.Modulus != "" || jwk.Exponent != "" {
			return nil, errors.New("sudomimus token: expected an ML-DSA-44 AKP key")
		}
		raw, err := decodeKeyField(jwk.PublicKey)
		if err != nil {
			return nil, err
		}
		return marshalMLDSA44PublicKey(raw)
	default:
		return nil, fmt.Errorf("sudomimus token: unsupported JWK key type %q", jwk.KeyType)
	}
}

func decodeKeyField(value string) ([]byte, error) {
	raw, err := base64.RawURLEncoding.Strict().DecodeString(value)
	if err != nil || len(raw) == 0 || base64.RawURLEncoding.EncodeToString(raw) != value {
		return nil, errors.New("sudomimus token: invalid unpadded base64url key material")
	}
	return raw, nil
}
