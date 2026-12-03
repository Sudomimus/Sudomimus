package token

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"sort"
	"strings"
	"testing"

	"gopkg.in/yaml.v3"
)

// Hand-written token and JWK models must match the Connect and Session specs.
// Optional fields use the omitempty JSON tag.

type specSchema struct {
	Properties    map[string]yaml.Node `yaml:"properties"`
	Required      []string             `yaml:"required"`
	Discriminator struct {
		Mapping map[string]string `yaml:"mapping"`
	} `yaml:"discriminator"`
	OneOf []struct {
		Ref string `yaml:"$ref"`
	} `yaml:"oneOf"`
}

type specDoc struct {
	Components struct {
		Schemas map[string]specSchema `yaml:"schemas"`
	} `yaml:"components"`
}

func loadSpec(t *testing.T, service string) specDoc {
	t.Helper()
	dir, err := os.Getwd()
	if err != nil {
		t.Fatalf("getwd: %v", err)
	}
	for {
		candidate := filepath.Join(dir, "specs", service+".yaml")
		if _, statErr := os.Stat(candidate); statErr == nil {
			data, readErr := os.ReadFile(candidate)
			if readErr != nil {
				t.Fatalf("read spec: %v", readErr)
			}
			var doc specDoc
			if unmarshalErr := yaml.Unmarshal(data, &doc); unmarshalErr != nil {
				t.Fatalf("unmarshal spec: %v", unmarshalErr)
			}
			return doc
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			t.Fatalf("could not locate specs/%s.yaml walking up from working dir", service)
		}
		dir = parent
	}
}

func wireFields(t reflect.Type) map[string]bool {
	out := map[string]bool{}
	for i := 0; i < t.NumField(); i++ {
		tag := t.Field(i).Tag.Get("json")
		if tag == "" || tag == "-" {
			continue
		}
		parts := strings.Split(tag, ",")
		name := parts[0]
		hasOmitempty := false
		for _, opt := range parts[1:] {
			if opt == "omitempty" {
				hasOmitempty = true
			}
		}
		out[name] = !hasOmitempty
	}
	return out
}

func keys(m map[string]bool) []string {
	out := make([]string, 0, len(m))
	for k := range m {
		out = append(out, k)
	}
	sort.Strings(out)
	return out
}

func requiredKeys(m map[string]bool) []string {
	out := []string{}
	for k, req := range m {
		if req {
			out = append(out, k)
		}
	}
	sort.Strings(out)
	return out
}

func TestModelsMatchSpec(t *testing.T) {
	type model struct {
		service, schema string
		fields          map[string]bool
	}
	cases := []model{
		{"connect", "AccessTokenBody", wireFields(reflect.TypeOf(AccessTokenBody{}))},
		{"connect", "RefreshTokenBody", wireFields(reflect.TypeOf(RefreshTokenBody{}))},
		{"connect", "AccessTokenHeader", wireFields(reflect.TypeOf(Header{}))},
		{"connect", "RefreshTokenHeader", wireFields(reflect.TypeOf(Header{}))},
		{"session", "ApplicationJwksResponse", wireFields(reflect.TypeOf(ApplicationJWKS{}))},
	}

	// JWK parameters are required per variant. Inspect the actual JSON emitted
	// for each Core key against the corresponding discriminator branch.
	union := loadSpec(t, "session").Components.Schemas["ApplicationJsonWebKey"]
	variants := map[string]bool{}
	for _, key := range loadSigningFixtures(t).JWKS.Keys {
		ref := union.Discriminator.Mapping[key.KeyType]
		if ref == "" {
			t.Fatalf("no spec branch for %q", key.KeyType)
		}
		variants[ref] = true
		raw, err := json.Marshal(key)
		if err != nil {
			t.Fatal(err)
		}
		var properties map[string]json.RawMessage
		if err := json.Unmarshal(raw, &properties); err != nil {
			t.Fatal(err)
		}
		fields := make(map[string]bool, len(properties))
		for name := range properties {
			fields[name] = true
		}
		cases = append(cases, model{"session", strings.TrimPrefix(ref, "#/components/schemas/"), fields})
	}
	for _, branch := range union.OneOf {
		if !variants[branch.Ref] {
			t.Fatalf("no key fixture for spec branch %s", branch.Ref)
		}
	}

	for _, tc := range cases {
		t.Run(tc.service+"/"+tc.schema, func(t *testing.T) {
			doc := loadSpec(t, tc.service)
			schema, ok := doc.Components.Schemas[tc.schema]
			if !ok {
				t.Fatalf("spec schema %q not found", tc.schema)
			}

			specProps := []string{}
			for name := range schema.Properties {
				specProps = append(specProps, name)
			}
			sort.Strings(specProps)

			fields := tc.fields

			if got := keys(fields); !reflect.DeepEqual(got, specProps) {
				t.Errorf("field set drifted from spec %q\n  spec:   %v\n  struct: %v", tc.schema, specProps, got)
			}

			specRequired := append([]string{}, schema.Required...)
			sort.Strings(specRequired)
			if got := requiredKeys(fields); !reflect.DeepEqual(got, specRequired) {
				t.Errorf("required set drifted from spec %q (json `omitempty` convention)\n  spec-required:   %v\n  struct-required: %v",
					tc.schema, specRequired, got)
			}
		})
	}
}
