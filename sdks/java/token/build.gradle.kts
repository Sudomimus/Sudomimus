plugins {
    `java-library`
    `maven-publish`
}

description = "Parse and verify Sudomimus application JWTs (RS256 and ML-DSA-44)."

dependencies {
    implementation("org.bouncycastle:bcprov-jdk18on:1.87")
    api("com.fasterxml.jackson.core:jackson-databind:2.23.1")

    testImplementation(platform("org.junit:junit-bom:5.14.5"))
    testImplementation("org.junit.jupiter:junit-jupiter")
    testRuntimeOnly("org.junit.platform:junit-platform-launcher")

    testImplementation("com.fasterxml.jackson.dataformat:jackson-dataformat-yaml:2.23.1")
}

publishing {
    publications {
        create<MavenPublication>("maven") {
            from(components["java"])
            artifactId = "sudomimus-token"
            pom {
                name.set("Sudomimus Token")
                description.set(project.description)
                url.set("https://github.com/sudomimus/sudomimus")
                licenses {
                    license {
                        name.set("MIT")
                        url.set("https://opensource.org/license/mit")
                    }
                }
            }
        }
    }
}
