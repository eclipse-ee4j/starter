#if (${jakartaVersion} == '8')
    #if (${runtime} == 'payara')
        #if (${javaVersion} == '17')
            #if (${profile} == 'full')
                #set ($baseImage = "payara/server-full:5.2022.5-jdk17")
            #else
                #set ($baseImage = "payara/server-web:5.2022.5-jdk17")
            #end
        #elseif (${javaVersion} == '11')
            #if (${profile} == 'full')
                #set ($baseImage = "payara/server-full:5.2022.5-jdk11")
            #else
                #set ($baseImage = "payara/server-web:5.2022.5-jdk11")
            #end
        #else
            #if (${profile} == 'full')
                #set ($baseImage = "payara/server-full:5.2022.5")
            #else
                #set ($baseImage = "payara/server-web:5.2022.5")
            #end
        #end
        #set ($deployDirectory = "$DEPLOY_DIR")
    #elseif (${runtime} == 'tomee')
        #if (${javaVersion} == '17')
            #set ($baseImage = "tomee:8-jre17-plume")
        #elseif (${javaVersion} == '11')
            #set ($baseImage = "tomee:8-jre11-plume")
        #elseif (${javaVersion} == '8')
            #set ($baseImage = "tomee:8-jre8-plume")
        #else
            #set ($baseImage = "tomee:8-plume")
        #end
        #set ($deployDirectory = "/usr/local/tomee/webapps/")
    #elseif (${runtime} == 'wildfly')
        #if (${javaVersion} == '17')
            #set ($baseImage = "quay.io/wildfly/wildfly:26.1.2.Final-jdk17")
        #elseif (${javaVersion} == '11')
            #set ($baseImage = "quay.io/wildfly/wildfly:26.1.2.Final-jdk11")
        #else
            #set ($baseImage = "quay.io/wildfly/wildfly:26.1.2.Final")
        #end
        #set ($deployDirectory = "/opt/jboss/wildfly/standalone/deployments/")
    #end
#elseif (${jakartaVersion} == '11')
    #if (${runtime} == 'glassfish')
        #set ($baseImage = "ghcr.io/eclipse-ee4j/glassfish:8.0.2")
        #set ($deployDirectory = "/opt/gfinstall/glassfish/domains/domain1/autodeploy")
    #elseif (${runtime} == 'payara')
        #if (${profile} == 'full')
            #set ($baseImage = "payara/server-full:7.2026.6")
        #else
            #set ($baseImage = "payara/server-web:7.2026.6")
        #end
        #set ($deployDirectory = "$DEPLOY_DIR")
    #end
#else
    #if (${runtime} == 'glassfish')
        #if (${javaVersion} == '21')
            #set ($baseImage = "ghcr.io/eclipse-ee4j/glassfish:7.1.0")
        #else
            #set ($baseImage = "ghcr.io/eclipse-ee4j/glassfish:7.0.25")
        #end
        #set ($deployDirectory = "/opt/glassfish7/glassfish/domains/domain1/autodeploy")    
    #elseif (${runtime} == 'payara')
        #if (${javaVersion} == '21')
            #if (${profile} == 'full')
                #set ($baseImage = "payara/server-full:6.2025.11-jdk21")
            #else
                #set ($baseImage = "payara/server-web:6.2025.11-jdk21")
            #end
        #elseif (${javaVersion} == '17')
            #if (${profile} == 'full')
                #set ($baseImage = "payara/server-full:6.2025.11-jdk17")
            #else
                #set ($baseImage = "payara/server-web:6.2025.11-jdk17")
            #end
        #else
            #if (${profile} == 'full')
                #set ($baseImage = "payara/server-full:6.2025.11")
            #else
                #set ($baseImage = "payara/server-web:6.2025.11")
            #end
        #end
        #set ($deployDirectory = "$DEPLOY_DIR")
    #elseif (${runtime} == 'tomee')
        #if (${javaVersion} == '17')
            #set ($baseImage = "tomee:9-jre17-plume")
        #elseif (${javaVersion} == '11')
            #set ($baseImage = "tomee:9-jre11-plume")
        #else
            #set ($baseImage = "tomee:9-plume")
        #end
        #set ($deployDirectory = "/usr/local/tomee/webapps/")
    #elseif (${runtime} == 'wildfly')
        #if (${javaVersion} == '21')
            #set ($baseImage = "quay.io/wildfly/wildfly:40.0.1.Final-jdk21")
        #elseif (${javaVersion} == '17')
            #set ($baseImage = "quay.io/wildfly/wildfly:40.0.1.Final-jdk17")
        #else
            #set ($baseImage = "quay.io/wildfly/wildfly:34.0.1.Final-jdk11")
        #end
        #set ($deployDirectory = "/opt/jboss/wildfly/standalone/deployments/")
    #end
#end
#if (${runtime} == 'open-liberty')
    #if (${javaVersion} == '21')
        #set ($baseImage = "icr.io/appcafe/open-liberty:full-java21-openj9-ubi-minimal")
    #elseif (${javaVersion} == '17')
        #set ($baseImage = "icr.io/appcafe/open-liberty:full-java17-openj9-ubi-minimal")
    #elseif (${javaVersion} == '11')
        #set ($baseImage = "icr.io/appcafe/open-liberty:full-java11-openj9-ubi-minimal")
    #elseif (${javaVersion} == '8')
        #set ($baseImage = "icr.io/appcafe/open-liberty:full-java8-openj9-ubi-minimal")
    #else
        #set ($baseImage = "icr.io/appcafe/open-liberty")
    #end
    #set ($deployDirectory = "/config/apps/")
#end
FROM $baseImage
#if (${runtime} == 'open-liberty')
COPY src/main/liberty/config/server.xml /config/server.xml
#end
COPY target/${artifactId}.war $deployDirectory
#if ((${runtime} == 'wildfly') && (${profile} == 'full'))
CMD ["/opt/jboss/wildfly/bin/standalone.sh", "-b", "0.0.0.0", "-bmanagement", "0.0.0.0", "-c","standalone-full.xml"]
#end
