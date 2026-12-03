package token

import (
	"bytes"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/x509"
	"crypto/x509/pkix"
	"encoding/asn1"
	"encoding/json"
	"encoding/pem"
	"errors"

	"github.com/cloudflare/circl/sign/mldsa/mldsa44"
)

const (
	rs256   = "RS256"
	mlDSA44 = "ML-DSA-44"
)

// RFC 9881 identifies pure ML-DSA-44 in SubjectPublicKeyInfo with absent parameters.
var oidMLDSA44 = asn1.ObjectIdentifier{2, 16, 840, 1, 101, 3, 4, 3, 17}

type subjectPublicKeyInfo struct {
	Algorithm pkix.AlgorithmIdentifier
	PublicKey asn1.BitString
}

func marshalMLDSA44PublicKey(raw []byte) ([]byte, error) {
	if len(raw) != mldsa44.PublicKeySize {
		return nil, errors.New("invalid ML-DSA-44 public key length")
	}
	return asn1.Marshal(subjectPublicKeyInfo{
		Algorithm: pkix.AlgorithmIdentifier{Algorithm: oidMLDSA44},
		PublicKey: asn1.BitString{Bytes: raw, BitLength: len(raw) * 8},
	})
}

func parsePublicKeyPEM(value string) (crypto.PublicKey, error) {
	data := bytes.TrimSpace([]byte(value))
	block, rest := pem.Decode(data)
	if block == nil || len(rest) != 0 || len(block.Headers) != 0 ||
		!bytes.HasPrefix(data, []byte("-----BEGIN ")) || bytes.Count(data, []byte("-----BEGIN ")) != 1 {
		return nil, errors.New("expected one PEM public key")
	}
	switch block.Type {
	case "RSA PUBLIC KEY":
		return x509.ParsePKCS1PublicKey(block.Bytes)
	case "PUBLIC KEY":
		var info subjectPublicKeyInfo
		trailing, err := asn1.Unmarshal(block.Bytes, &info)
		if err != nil || len(trailing) != 0 {
			return nil, errors.New("invalid SubjectPublicKeyInfo")
		}
		if !info.Algorithm.Algorithm.Equal(oidMLDSA44) {
			return x509.ParsePKIXPublicKey(block.Bytes)
		}
		// Comparing the canonical DER also rejects parameters, extra fields and unused bits.
		canonical, err := marshalMLDSA44PublicKey(info.PublicKey.Bytes)
		if err != nil || !bytes.Equal(canonical, block.Bytes) {
			return nil, errors.New("invalid ML-DSA-44 SubjectPublicKeyInfo")
		}
		var key mldsa44.PublicKey
		if err := key.UnmarshalBinary(info.PublicKey.Bytes); err != nil {
			return nil, err
		}
		return &key, nil
	default:
		return nil, errors.New("unsupported public key PEM type")
	}
}

// Read the algorithm from the same bytes passed to the signature verifier.
func protectedAlgorithm(signingInput []byte) string {
	encoded, body, ok := bytes.Cut(signingInput, []byte("."))
	if !ok || len(body) == 0 || bytes.IndexByte(body, '.') >= 0 {
		return ""
	}
	header, err := b64url.DecodeString(string(encoded))
	if err != nil {
		return ""
	}
	var fields map[string]json.RawMessage
	if err := json.Unmarshal(header, &fields); err != nil {
		return ""
	}
	var algorithm string
	if err := json.Unmarshal(fields["alg"], &algorithm); err != nil {
		return ""
	}
	return algorithm
}

func verifyApplicationSignature(publicKeyPEM, algorithm string, message, signature []byte) bool {
	key, err := parsePublicKeyPEM(publicKeyPEM)
	if err != nil {
		return false
	}
	switch key := key.(type) {
	case *rsa.PublicKey:
		return algorithm == rs256 && validApplicationRSAKey(key) && verifyRS256(key, message, signature)
	case *mldsa44.PublicKey:
		return algorithm == mlDSA44 && len(signature) == mldsa44.SignatureSize &&
			mldsa44.Verify(key, message, nil, signature)
	default:
		return false
	}
}

func validApplicationRSAKey(key *rsa.PublicKey) bool {
	// Go bounds RSA public exponents at 31 bits, well below the minimum modulus.
	return key.N.BitLen() >= 2048 && key.N.Bit(0) == 1 &&
		key.E >= 3 && key.E%2 == 1 && key.E <= 1<<31-1
}

func verifyRS256(key *rsa.PublicKey, message, signature []byte) bool {
	digest := sha256.Sum256(message)
	return rsa.VerifyPKCS1v15(key, crypto.SHA256, digest[:], signature) == nil
}
